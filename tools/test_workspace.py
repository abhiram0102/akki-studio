from pathlib import Path
import tempfile
import unittest
import shutil
from tools.workspace import Folder, handler
from http.server import ThreadingHTTPServer
from urllib.request import Request, urlopen
from urllib.error import HTTPError
import threading
import json


class Workspace(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.file = self.root/"workspace.py"
        shutil.copyfile(Path(__file__).with_name("workspace.py"), self.file)
        self.folder = Folder(self.root)
        self.addCleanup(self.folder.pool.shutdown)
        if self.folder.notification:
            from tools.workspace import kernel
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
        server = ThreadingHTTPServer(("127.0.0.1",0),handler(self.folder))
        threading.Thread(target=server.serve_forever,daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        url = f"http://127.0.0.1:{server.server_port}"
        def post(origin, paths):
            body = json.dumps(dict(id=self.folder.key,paths=paths)).encode()
            with urlopen(Request(url+"/workspace/index",body,headers={"Origin":origin,"X-Studio-Client":"1"}),timeout=4) as r:
                return json.load(r)
        with self.assertRaises(HTTPError) as err:
            post("https://example.com", [self.file.name])
        self.assertEqual(err.exception.code,403)
        with self.assertRaises(HTTPError):
            post(url,["../workspace.py"])
        self.assertEqual(post(url,[self.file.name])[self.file.name][1],self.file.read_bytes().decode())
