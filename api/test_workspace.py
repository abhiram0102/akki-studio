from pathlib import Path
import tempfile
import unittest
import shutil
import hashlib
import subprocess
from unittest.mock import patch
from fastapi.testclient import TestClient
from main import app
from routers.workspace import Folder, folders


class Workspace(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.file = self.root/"workspace.py"
        shutil.copyfile(Path(__file__).with_name("routers")/"workspace.py", self.file)
        self.folder = Folder(self.root)
        self.addCleanup(self.folder.pool.shutdown)
        if self.folder.notification:
            from routers.workspace import kernel
            self.addCleanup(kernel.FindCloseChangeNotification, self.folder.notification)
        self.folder.refresh()

    def test_revision_and_scope(self):
        rev = self.folder.revision
        self.folder.refresh(True)
        self.assertEqual(self.folder.revision, rev)
        self.assertEqual(self.folder.read(self.file.name, 100000), self.file.read_bytes())
        with self.assertRaises(ValueError):
            self.folder.read("../workspace.py", 100)
        with self.assertRaises(ValueError):
            self.folder.read("workspace.py", 10)
        self.file.rename(self.root/"changed.py")
        (self.root/".env").touch()
        (self.root/".git").mkdir()
        (self.root/".git"/"config").touch()
        self.folder.refresh(True)
        self.assertEqual(self.folder.revision,rev+1)
        self.assertEqual(list(self.folder.files),["changed.py"])

    def test_origin_and_batch(self):
        with patch.dict(folders,{self.folder.key:self.folder}), TestClient(app,base_url="http://localhost") as client:
            endpoint="/api/protected/folders/"
            body={"id":self.folder.key,"paths":[self.file.name]}
            self.assertEqual(client.post(endpoint+"index",json=body).status_code,403)
            client.headers.update({"X-Studio-Client":"1","Origin":"https://example.com"})
            self.assertEqual(client.post(endpoint+"index",json=body).status_code,403)
            client.headers.update({"Origin":"http://localhost"})
            self.assertEqual(client.post(endpoint+"index",json={**body,"paths":["../workspace.py"]}).status_code,400)
            response=client.post(endpoint+"index",json=body).json()
            raw=self.file.read_bytes()
            self.assertEqual(response["files"][self.file.name][1],raw.decode())
            edit={"id":self.folder.key,"path":self.file.name,"before":hashlib.sha256(raw).hexdigest(),"text":"# changed"}
            self.assertEqual(client.post(endpoint+"save",json=edit).status_code,403)
            self.folder.writable=True
            self.assertEqual(client.post(endpoint+"save",json=edit).status_code,200)
            self.assertEqual(self.file.read_text(),"# changed")
            self.assertEqual(client.post(endpoint+"save",json=edit).status_code,409)

    @unittest.skipUnless(shutil.which("git"),"git not installed")
    def test_batch_reads_local_edits(self):
        for i in range(12):
            (self.root/f"item{i}.py").write_text(f"n = {i}\n")
        for args in (["init","-q"],["add","."]):
            subprocess.run(["git",*args],cwd=self.root,check=True,capture_output=True)
        self.folder.git=True
        self.file.write_text("# local")
        self.folder.refresh(True)
        result=self.folder.batch(list(self.folder.files))
        self.assertGreater(result["git"],0)
        for name,(_,text) in result["files"].items():
            self.assertEqual(text,(self.root/name).read_bytes().decode())
