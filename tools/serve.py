"""Local WSGI process pool for trusted, reviewed Studio releases."""
import ctypes
import errno
import importlib
import os
import sys
from wsgiref.simple_server import make_server, WSGIRequestHandler


class LocalRequest(WSGIRequestHandler):
    def get_environ(self):
        env = super().get_environ()
        env["wsgi.multiprocess"] = True
        return env

    def setup(self):
        self.request.settimeout(12)
        super().setup()


def restrict():
    # Bind once before loading user code. App workers cannot open connections.
    lib = ctypes.CDLL("libseccomp.so.2")
    lib.seccomp_init.restype = ctypes.c_void_p
    ctx = ctypes.c_void_p(lib.seccomp_init(0x7fff0000))
    if not ctx:
        raise RuntimeError("seccomp unavailable")
    for name in ("socket", "connect", "bind", "listen", "ptrace", "setsid", "unshare", "mount"):
        number = lib.seccomp_syscall_resolve_name(name.encode())
        if number >= 0 and lib.seccomp_rule_add(ctx, 0x50000 | errno.EPERM, number, 0):
            raise RuntimeError(name)
    if lib.seccomp_load(ctx):
        raise RuntimeError("Failed to limit network access")


if __name__ == "__main__":
    module, target = sys.argv[1].split(":")
    server = make_server("0.0.0.0", 8000, None, handler_class=LocalRequest)
    restrict()
    workers = int(sys.argv[2])
    sys.path.insert(0, "/srv/app")
    for _ in range(workers):
        if os.fork() == 0:
            application = getattr(importlib.import_module(module), target)
            if not callable(application):
                raise TypeError("Expected a WSGI callable")
            def serve(env, start_response):
                env["wsgi.multiprocess"] = workers > 1
                def respond(status, headers, exc_info=None):
                    return start_response(status, headers + [("X-Studio-Worker", str(os.getpid()))], exc_info)
                return application(env, respond)
            server.set_app(serve)
            server.serve_forever()
            sys.exit(0)
    # Fail closed on a worker crash. Docker stops the other processes too.
    os.wait()
    sys.exit(1)
