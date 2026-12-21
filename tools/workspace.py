"""Read-only local workspace for the Studio browser app. Python 3.10+, no dependencies."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import mimetypes
import os
from pathlib import Path
import re
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

PUBLIC = Path(__file__).resolve().parents[1] / "dist"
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
    def __init__(self, root):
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
            pending = [(str(self.root), "")]
            while pending:
                directory, prefix = pending.pop()
                with os.scandir(directory) as entries:
                    for item in entries:
                        name = item.name
                        path = prefix + name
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


def handler(folder):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def reply(self, value, mime="application/json", status=200):
            if not isinstance(value, bytes):
                value = json.dumps(value, separators=(",", ":")).encode()
            self.send_response(status)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(value)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cross-Origin-Resource-Policy", "same-origin")
            self.send_header("Content-Security-Policy", "frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
            self.end_headers()
            self.wfile.write(value)

        def allowed(self):
            return self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"

        def do_GET(self):
            path = urlsplit(self.path).path
            if not self.allowed():
                return self.send_error(403)
            if path == "/":
                path = "/index.html"
            if not re.fullmatch(r"/(?:index\.html|main\.(?:js|css)|indexWorker\.js|workspaceWorker\.js|[\w.-]+\.woff2?)", path):
                return self.send_error(404)
            asset = PUBLIC / path[1:]
            if not asset.is_file():
                return self.send_error(404)
            mime = "text/javascript" if path.endswith(".js") else mimetypes.guess_type(path)[0]
            self.reply(asset.read_bytes(), mime or "application/octet-stream")

        def do_POST(self):
            origin = f"http://127.0.0.1:{self.server.server_port}"
            if not self.allowed() or self.headers.get("Origin") != origin or self.headers.get("X-Studio-Client") != "1":
                return self.send_error(403)
            try:
                size = int(self.headers["Content-Length"])
                if not 0 <= size <= 262144:
                    raise ValueError()
                body = json.loads(self.rfile.read(size))
                if self.path == "/workspace/list":
                    folder.refresh(body.get("force") is True)
                    result = dict(id=folder.key, name=folder.root.name, revision=folder.session+str(folder.revision), watching=bool(folder.notification))
                    if body.get("revision") != result["revision"] or body.get("id") != folder.key:
                        result["files"] = folder.files
                    return self.reply(result)
                if body.get("id") != folder.key:
                    return self.send_error(403)
                if self.path == "/workspace/file":
                    return self.reply(folder.read(body["path"], 8*1024*1024), "application/octet-stream")
                if self.path == "/workspace/index":
                    paths = body["paths"]
                    if not isinstance(paths,list) or len(paths)>512:
                        raise ValueError()
                    if any(p not in folder.files or not CODE.search(p) for p in paths):
                        raise ValueError()
                    if sum(int(folder.files[p].split(":")[0]) for p in paths) > 8*1024*1024:
                        raise ValueError()
                    data = dict(zip(paths, folder.pool.map(folder.source, paths)))
                    return self.reply(data)
                self.send_error(404)
            except (TypeError, ValueError, KeyError, AttributeError, OSError):
                self.reply({"error":"Could not read this workspace entry. Check access and refresh."},status=400)
    return Handler


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory",type=Path)
    parser.add_argument("--port",type=int,default=8810)
    args = parser.parse_args()
    if not (PUBLIC/"workspaceWorker.js").exists():
        parser.error("Build Studio first with npm run build")
    if not args.directory.is_dir():
        parser.error("Select a directory")
    server = ThreadingHTTPServer(("127.0.0.1",args.port),handler(Folder(args.directory)))
    print(f"http://127.0.0.1:{server.server_port}/?workspace=local",flush=True)
    server.serve_forever()
