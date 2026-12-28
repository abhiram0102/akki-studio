"""Opt-in ASGI development traces. Never retain frame objects or payloads."""
import dis
import asyncio
import json
import os
import tempfile
import re
import secrets
import sys
from contextvars import ContextVar
from pathlib import Path
from time import perf_counter

from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import JSONResponse

_active = ContextVar("studio_profile", default=None)


def _profile(frame, event, result):
    if event not in ("call", "return"):
        return
    state = _active.get()
    if not state or state["done"]:
        return
    code = frame.f_code
    filename = code.co_filename
    if not filename.startswith(state["root"]) or filename == __file__ or code.co_name.startswith("<"):
        return
    events = state["events"]
    if len(events) >= 256:
        state["limited"] = True
        return
    if event == "call" and id(frame) in state["paused"]:
        state["paused"].discard(id(frame))
        event = "resume"
    if event == "return":
        op = dis.opname[code.co_code[frame.f_lasti]] if frame.f_lasti >= 0 else ""
        # CPython 3.10 leaves f_lasti immediately before YIELD_FROM at await.
        following = frame.f_lasti + 2
        if (sys.version_info[:2] == (3, 10) and following < len(code.co_code)
                and dis.opname[code.co_code[following]] == "YIELD_FROM"):
            op = "YIELD_FROM"
        if op.startswith("YIELD"):
            event = "suspend"
            state["paused"].add(id(frame))
        elif not op.startswith("RETURN"):
            event = "unwind"
    names = code.co_varnames[:min(code.co_argcount + code.co_kwonlyargcount, 12)]
    info = ", ".join(f"{n}: {type(frame.f_locals[n]).__name__}" for n in names if n in frame.f_locals) if event in ("call", "resume") else type(result).__name__
    events.append(dict(kind=event, file=filename[len(state["root"]):].replace(os.sep, "/"), module=frame.f_globals.get("__name__", ""), line=frame.f_lineno,
                       name=code.co_name, info=info[:240], ms=round((perf_counter()-state["start"])*1000, 2)))


class TraceMiddleware:
    def __init__(self, app, root):
        self.app = app
        self.root = str(Path(root).resolve()) + os.sep if root else None
        self.reports = {}
        if self.root:
            self.directory = Path(tempfile.gettempdir()) / "studio-request-reports"
            self.directory.mkdir(mode=0o700, exist_ok=True)
            if self.directory.is_symlink() or (hasattr(os, "getuid") and self.directory.stat().st_uid != os.getuid()) or (os.name == "posix" and self.directory.stat().st_mode & 0o077):
                raise RuntimeError("Unsafe trace directory")
        self.users = 0

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = Headers(scope=scope)
        now = perf_counter()
        if self.root and scope["path"] == "/api/studio-runtime-report":
            key = headers.get("x-studio-report", "")
            record = self.reports.get(key)
            if re.fullmatch(r"[A-Za-z0-9_-]{32}", key):
                path = self.directory / key
                try:
                    record = json.loads(path.read_text())
                    path.unlink(missing_ok=True)
                except (OSError, ValueError):
                    pass
            if not record or now-record["start"] > 120:
                response = JSONResponse({}, 404)
            else:
                response = JSONResponse({k: v for k, v in record.items() if k not in ("root", "start", "paused")},
                                        headers={"Cache-Control": "no-store"})
                if record["done"]:
                    self.reports.pop(key, None)
            return await response(scope, receive, send)
        trace_id = headers.get("x-studio-trace", "")
        if not re.fullmatch(r"[a-f0-9-]{36}", trace_id):
            return await self.app(scope, receive, send)
        state = dict(start=now, root=self.root, paused=set(), events=[], received=0, chunks=0, size=0, done=False, limited=False)
        key = None
        if self.root and headers.get("host","").split(":")[0] in ("localhost","127.0.0.1") and headers.get("sec-fetch-site") == "same-origin" and sys.getprofile() in (None, _profile):
            self.reports = {k:v for k,v in self.reports.items() if now-v["start"] < 120}
            if len(self.reports) < 64:
                key = secrets.token_urlsafe(24)
                self.reports[key] = state
                token = _active.set(state)
                self.users += 1
                sys.setprofile(_profile)

        async def observe_receive():
            message = await receive()
            if message["type"] == "http.request":
                state["received"] += len(message.get("body", b""))
            return message

        async def emit(message):
            if message["type"] == "http.response.start":
                out = MutableHeaders(scope=message)
                route, endpoint = scope.get("route"), scope.get("endpoint")
                if route and endpoint:
                    out["X-Studio-Trace"] = trace_id
                    out["X-Studio-Handler"] = f"{endpoint.__module__}.{endpoint.__qualname__}".encode("ascii", "replace").decode()[:250]
                    out["X-Studio-Route"] = route.path.encode("ascii", "replace").decode()[:250]
                    out["X-Studio-Ms"] = f"{(perf_counter()-now)*1000:.2f}"
                    if key:
                        out["X-Studio-Report"] = key
            elif message["type"] == "http.response.body":
                size = len(message.get("body", b""))
                state["size"] += size
                state["chunks"] += int(size > 0)
                state["complete"] = not message.get("more_body", False)
            await send(message)

        try:
            await self.app(scope, observe_receive if key else receive, emit)
        finally:
            if key:
                state.update(done=True, elapsed=round((perf_counter()-now)*1000, 2))
                _active.reset(token)
                self.reports.pop(key, None)
                path = self.directory / key
                try:
                    if len(list(self.directory.iterdir())) < 128:
                        with tempfile.NamedTemporaryFile(mode="w", dir=self.directory, delete=False) as tmp:
                            json.dump({k:v for k,v in state.items() if k not in ("paused","root")}, tmp)
                        os.replace(tmp.name, path)
                        asyncio.get_running_loop().call_later(120, path.unlink, True)
                except OSError:
                    pass
                self.users -= 1
                if not self.users and sys.getprofile() is _profile:
                    sys.setprofile(None)


def install_request_trace(app, root=None):
    app.add_middleware(TraceMiddleware, root=root)
