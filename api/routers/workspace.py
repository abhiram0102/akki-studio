"""Opt-in local folder mounts for Studio. No client-selected host paths."""
from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field
import subprocess
import tempfile
import stat
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import re
import threading
import time

SKIP = set(".git .ssh .venv venv node_modules __pycache__ .cache .next .pytest_cache dist coverage build .worktrees target .pnpm-store".split())
PROTECTED = re.compile(r"(?i)^(?:\.env.*|\.npmrc|\.pypirc|credentials.*|secrets?.*|id_rsa|id_ed25519|.*\.(?:pem|key|pfx|p12))$")
CACHE = re.compile(r"(?:^|/)(?:\.local/share/pnpm/store|\.npm/_cacache|\.yarn/(?:unplugged|cache))$")
CODE = re.compile(r"(?i)\.(?:py|[cm]?[jt]sx?)$")


if os.name == "nt":
    import ctypes
    import msvcrt
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    final_path = kernel.GetFinalPathNameByHandleW
    final_path.argtypes = [ctypes.c_void_p, ctypes.c_wchar_p, ctypes.c_ulong, ctypes.c_ulong]
    final_path.restype = ctypes.c_ulong

    kernel.FindFirstChangeNotificationW.argtypes = [ctypes.c_wchar_p,ctypes.c_int,ctypes.c_ulong]
    kernel.FindFirstChangeNotificationW.restype = ctypes.c_void_p
    kernel.FindNextChangeNotification.argtypes = [ctypes.c_void_p]
    kernel.FindCloseChangeNotification.argtypes = [ctypes.c_void_p]
    kernel.WaitForSingleObject.argtypes = [ctypes.c_void_p,ctypes.c_ulong]

    def same_file(stream, path):
        # Check the opened object before reading, even if a symlink was swapped
        # between directory enumeration and open.
        buf = ctypes.create_unicode_buffer(len(str(path))+8)
        size = final_path(msvcrt.get_osfhandle(stream.fileno()), buf, len(buf), 0)
        return 0 < size < len(buf) and buf.value.removeprefix("\\\\?\\") == str(path)
else:
    def same_file(stream, path):
        import stat
        info = os.fstat(stream.fileno())
        return (stat.S_ISREG(info.st_mode) and path.resolve(strict=True) == path
                and os.path.samestat(info, path.stat(follow_symlinks=False)))


class Folder:
    def __init__(self, root, writable=False, git=False):
        self.writable = writable
        self.git = git
        self.objects = {}
        self.root = root.resolve(strict=True)
        self.key = hashlib.sha256(os.fsencode(self.root)).hexdigest()
        self.lock = threading.Lock()
        self.files = {}
        self.revision = 0
        self.session = os.urandom(12).hex()
        self.checked = 0
        self.pool = ThreadPoolExecutor(max_workers=8)
        self.notification = None
        if os.name == "nt":
            handle = kernel.FindFirstChangeNotificationW(str(self.root), True, 0x1B)
            if handle != ctypes.c_void_p(-1).value:
                self.notification = handle

    def refresh(self, force=False):
        with self.lock:
            if self.notification:
                state = kernel.WaitForSingleObject(self.notification, 0)
                if state == 258 and not force and self.revision and time.monotonic()-self.checked<60:
                    return
                if state != 258 and (state != 0 or not kernel.FindNextChangeNotification(self.notification)):
                    kernel.FindCloseChangeNotification(self.notification)
                    self.notification = None
            elif not force and self.revision and time.monotonic()-self.checked < 2:
                return
            found = {}
            repositories = []
            pending = [(str(self.root), "")]
            while pending:
                directory, prefix = pending.pop()
                with os.scandir(directory) as entries:
                    for item in entries:
                        name = item.name
                        path = prefix + name
                        if name == ".git" and self.git and item.is_dir(follow_symlinks=False):
                            repositories.append((directory,prefix))
                        if name.lower() in SKIP or PROTECTED.match(name) or CACHE.search(path):
                            continue
                        if item.is_symlink() or getattr(item, "is_junction", lambda: False)():
                            continue
                        try:
                            if item.is_dir(follow_symlinks=False):
                                pending.append((item.path, path+"/"))
                            elif item.is_file(follow_symlinks=False):
                                info = item.stat(follow_symlinks=False)
                                if getattr(info, "st_file_attributes", 0) & 0x400:
                                    continue
                                found[path] = f"{info.st_size}:{info.st_mtime_ns}:{info.st_ctime_ns}"
                        except FileNotFoundError:
                            continue
            if found != self.files or not self.revision:
                if self.git and (not self.objects or abs(len(found)-len(self.files))>256):
                    self.objects = self.git_objects(found,repositories)
                self.files = found
                self.revision += 1
            self.checked = time.monotonic()

    def read(self, path, limit):
        if path not in self.files:
            raise ValueError("File no longer indexed")
        file = os.path.join(self.root, path.replace("/",os.sep)) if os.name=="nt" else self.root / path
        with open(file, "rb") as stream:
            if not same_file(stream, file):
                raise ValueError("Linked files are not supported")
            data = stream.read(min(limit, int(self.files[path].split(":")[0]))+1)
        if len(data) != int(self.files[path].split(":")[0]) or len(data)>limit:
            raise ValueError("File exceeds preview limit")
        if re.search(rb"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----",data):
            raise ValueError("Protected file")
        return data


    def source(self, path):
        try:
            raw = self.read(path, 1500000)
            return (hashlib.sha256(raw).hexdigest(), raw.decode("utf-8")) if b"\0" not in raw else None
        except (ValueError, OSError):
            return None



    @staticmethod
    def git_read(root, args, payload=None):
        return subprocess.run(
            ["git","--no-replace-objects","-c","core.fsmonitor=false","-c","core.hooksPath=/dev/null",
             "-C",str(root),*args], input=payload, capture_output=True, check=True,
            env={**os.environ,"GIT_NO_LAZY_FETCH":"1","GIT_OPTIONAL_LOCKS":"0","GIT_TERMINAL_PROMPT":"0"},
            timeout=20, creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0)).stdout

    def git_objects(self, files, repositories):
        # Index entries are eligible only when both timestamps and byte size
        # match the current checkout. Untracked, dirty and conflicted files use disk.
        result = {}
        for root,prefix in repositories:
            try:
                data=self.git_read(root,["ls-files","--stage","--debug","-z"])
            except (OSError,subprocess.SubprocessError):
                continue
            for row in re.finditer(rb"(?m)^100(?:644|755) ([0-9a-f]{40,64}) 0\t([^\0]+)\0  ctime: (\d+):(\d+)\n  mtime: (\d+):(\d+)\n  dev: [^\n]+\n  uid: [^\n]+\n  size: (\d+)\tflags: 0\n",data):
                oid,name,ct,cn,mt,mn,size=row.groups()
                path=prefix+os.fsdecode(name)
                if not CODE.search(path):
                    continue
                stamp=f"{int(size)}:{int(mt)*1000000000+int(mn)}:{int(ct)*1000000000+int(cn)}"
                if files.get(path)==stamp:
                    result[path]=(root,oid,stamp)
        return result

    def batch(self, paths):
        groups={}
        result={}
        for path in paths:
            item=self.objects.get(path)
            if item and self.files.get(path)==item[2]:
                groups.setdefault(item[0],[]).append((path,item[1]))
        for root,items in groups.items():
            if len(items)<8:
                continue
            try:
                data=self.git_read(root,["cat-file","--batch","--buffer"],b"".join(oid+b"\n" for _,oid in items))
                pos=0
                for path,oid in items:
                    end=data.index(b"\n",pos)
                    header=data[pos:end].split()
                    if len(header)!=3 or header[0]!=oid or header[1]!=b"blob":
                        break
                    pos=end+1+int(header[2])
                    raw=data[end+1:pos]
                    pos+=1
                    expected=int(self.files[path].split(":")[0])
                    if len(raw)!=expected:
                        raw=raw.replace(b"\n",b"\r\n")
                    if len(raw)!=expected or b"\0" in raw or b"PRIVATE KEY-----" in raw:
                        continue
                    try:
                        result[path]=(hashlib.sha256(raw).hexdigest(),raw.decode())
                    except UnicodeError:
                        continue
            except (ValueError,KeyError,OSError,subprocess.SubprocessError):
                continue
        hits=len(result)
        fallback=[p for p in paths if p not in result]
        result.update(zip(fallback,self.pool.map(self.source,fallback)))
        return {"files":result,"git":hits}

    def save(self,path,before,text):
        if not self.writable or not CODE.search(path) or path not in self.files:
            raise HTTPException(403,"Only existing source files in writable folders can be saved.")
        target=self.root/path
        with self.lock:
            original=self.read(path,8388608)
            if hashlib.sha256(original).hexdigest()!=before:
                raise HTTPException(409,"Disk conflict. Reload or download your draft.")
            if b"\0" in original or target.stat().st_nlink!=1:
                raise HTTPException(409,"Binary or linked file. Save cancelled.")
            raw=text.encode()
            if len(raw)>8388608:
                raise HTTPException(413,"File exceeds 8 MiB.")
            mode=stat.S_IMODE(target.stat().st_mode)
            with tempfile.NamedTemporaryFile(dir=target.parent,delete=False) as tmp:
                name=tmp.name
            try:
                Path(name).write_bytes(raw)
                os.chmod(name,mode)
                if self.read(path,8388608)!=original:
                    raise HTTPException(409,"File changed during save.")
                os.replace(name,target)
                self.checked=0
            finally:
                Path(name).unlink(missing_ok=True)
        return {"saved":True}


router=APIRouter(prefix="/api/protected/folders")
folders={}
for option in json.loads(os.environ.get("STUDIO_FOLDERS") or "[]"):
    folder=Folder(Path(option["path"]),option.get("write") is True,option.get("git") is True)
    folders[folder.key]=folder


class Query(BaseModel):
    id:str
    path:str=""
    revision:str|None=None
    force:bool=False
    paths:list[str]=Field(default_factory=list,max_length=2048)


class Edit(Query):
    before:str
    text:str=Field(max_length=8388608)


def lookup(body):
    if body.id not in folders:
        raise HTTPException(404,"Unknown folder")
    return folders[body.id]


@router.get("")
def choices():
    return [dict(id=k,name=f.root.name,writable=f.writable) for k,f in folders.items()]


@router.post("/list")
def manifest(body:Query):
    f=lookup(body)
    f.refresh(body.force)
    revision=f.session+str(f.revision)
    info=dict(id=f.key,name=f.root.name,revision=revision,watching=bool(f.notification))
    if body.revision!=revision:
        info["files"]=f.files
    return Response(json.dumps(info,separators=(",",":")),media_type="application/json")


@router.post("/index")
def batch(body:Query):
    f=lookup(body)
    files=f.files
    if any(p not in files or not CODE.search(p) for p in body.paths):
        raise HTTPException(400,"Invalid index entry")
    if sum(int(files[p].split(":")[0]) for p in body.paths)>8388608:
        raise HTTPException(413,"Index batch too large")
    return Response(json.dumps(f.batch(body.paths),separators=(",",":"),ensure_ascii=False),media_type="application/json")


@router.post("/file")
def preview(body:Query):
    try:
        return Response(lookup(body).read(body.path,8388608),media_type="application/octet-stream")
    except (OSError,KeyError,ValueError):
        raise HTTPException(409,"File unavailable or larger than 8 MiB.")


@router.post("/save")
def save(body:Edit):
    try:
        return lookup(body).save(body.path,body.before,body.text)
    except (OSError,KeyError,ValueError):
        raise HTTPException(409,"File changed or unavailable. Reload before saving.")
