"""Local, single-job Studio executor. No mounts, credentials or project networking."""
import ctypes as C
import errno
import base64
import json
import os
import re
import resource
import subprocess
import sys
import tempfile
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path


def restrict():
    os.setgroups([])
    os.setgid(65534)
    os.setuid(65534)
    for limit, value in [(resource.RLIMIT_CPU, 15), (resource.RLIMIT_FSIZE, 512000),
                         (resource.RLIMIT_NOFILE, 96), (resource.RLIMIT_CORE, 0)]:
        resource.setrlimit(limit, (value, value))
    lib = C.CDLL('libseccomp.so.2')
    lib.seccomp_init.restype = C.c_void_p
    ctx = C.c_void_p(lib.seccomp_init(0x7fff0000))
    if not ctx:
        raise RuntimeError()
    for name in 'socket connect bind listen accept accept4 ptrace process_vm_readv process_vm_writev fork vfork setsid setpgid unshare mount kill pidfd_getfd'.split():
        number = lib.seccomp_syscall_resolve_name(name.encode())
        if number >= 0 and lib.seccomp_rule_add(ctx, 0x50000 | errno.EPERM, number, 0):
            raise RuntimeError(name)
    if lib.seccomp_load(ctx):
        raise RuntimeError('sandbox unavailable')


# Record pytest outcomes separately from program output. In particular, never
# infer that tests ran from a success-looking line printed by a project.
SUITE = Path(__file__).with_name("flow.py").read_text() + "\n" + """
import ast, json, os, pytest, sys

# Keep only project line numbers and equality at simple numeric comparisons.
# No operand values, project expressions or overloaded comparisons are evaluated.
root = os.getcwd() + os.sep
comparisons = {}
flow_sites = {}
remaining = 12000
line_budget = 500000
byte_budget = 200000

def comparison_sites(path):
    if path not in comparisons:
        sites = {}
        try:
            with open(path, encoding="utf8") as src:
                tree = ast.parse(src.read(200000))
            flow_sites[path] = Sites(tree)
            for node in ast.walk(tree):
                if (isinstance(node, ast.Compare) and len(node.ops) == 1
                        and isinstance(node.left, ast.Name)
                        and isinstance(node.comparators[0], ast.Name)):
                    sites.setdefault(node.lineno, []).append((node.left.id, node.comparators[0].id))
        except (SyntaxError, OSError, ValueError, RecursionError, UnicodeError):
            pass
        comparisons[path] = sites
    return comparisons[path]

class Results:
    def __init__(self):
        self.cases = {}
        self.excluded = 0
        self.spectra = {}
        self.flow = {}
        self.flow_bytes = 0
        self.failures = []

    @pytest.hookimpl(hookwrapper=True)
    def pytest_runtest_call(self, item):
        global remaining, byte_budget
        if sys.argv[3] != "coverage" or remaining <= 0 or sys.gettrace():
            yield
            return
        hits = {}
        flow = Flow()
        def trace(frame, event, arg):
            global remaining, line_budget
            filename = frame.f_code.co_filename
            if remaining <= 0 or not filename.startswith(root) or not filename.endswith(".py"):
                return None
            if event == "line":
                line_budget -= 1
                if line_budget <= 0:
                    remaining = 0
                    return None
                path = filename[len(root):]
                lines = hits.setdefault(path, set())
                line = frame.f_lineno
                before = len(lines)
                lines.add(line)
                for left, right in comparison_sites(filename).get(line, ()):
                    a, b = frame.f_locals.get(left), frame.f_locals.get(right)
                    if type(a) in (int, float) and type(b) in (int, float) and a == b:
                        lines.add(-line)
                remaining -= len(lines) - before
            if event in ("line", "return") and filename in flow_sites:
                flow.observe(frame, event, arg, filename[len(root):], flow_sites[filename])
            return trace
        sys.settrace(trace)
        try:
            yield
        finally:
            sys.settrace(None)
            self.spectra[item.nodeid] = {p: sorted(v) for p, v in hits.items()}
            if self.flow_bytes < 100000 and flow.budget > 0:
                self.flow[item.nodeid] = {p: sorted(v) for p, v in flow.features.items()}
                self.flow_bytes += len(json.dumps({item.nodeid:self.flow[item.nodeid]}))
                if self.flow_bytes >= 100000:
                    self.flow.clear()
            byte_budget -= len(json.dumps({item.nodeid:self.spectra[item.nodeid]}))
            if remaining <= 0 or byte_budget <= 0:
                remaining = 0
                self.spectra.clear()

    def pytest_collection_finish(self, session):
        for item in session.items:
            self.cases[item.nodeid] = 'pending'

    def pytest_deselected(self, items):
        self.excluded += len(items)

    def pytest_collectreport(self, report):
        if report.skipped:
            self.excluded += 1

    def pytest_runtest_logreport(self, report):
        if report.when == 'teardown' and (report.failed or report.skipped) and report.nodeid in self.failures:
            self.failures.remove(report.nodeid)
        if sys.argv[3] == "coverage" and report.when == 'call' and report.failed and not hasattr(report, 'wasxfail'):
            self.failures.append(report.nodeid)
        if report.failed or report.skipped or hasattr(report, 'wasxfail'):
            self.cases[report.nodeid] = 'incomplete'
        elif report.when == 'call' and report.passed and self.cases.get(report.nodeid) == 'pending':
            self.cases[report.nodeid] = 'passed'

results = Results()
rc = pytest.main(['-q','-p','no:cacheprovider','--',sys.argv[2]],plugins=[results])
os.write(int(sys.argv[1]),json.dumps(vars(results)).encode())
sys.exit(rc)
"""

INVOKE = """
import asyncio, importlib, inspect, json, sys
module, name = sys.argv[1:]
fn = getattr(importlib.import_module(module), name)
data = json.load(sys.stdin)
result = fn(*data) if isinstance(data, list) else fn(data)
if inspect.iscoroutine(result):
    result = asyncio.run(result)
print(json.dumps({"result": result}, default=str))
"""


PIPELINE = """
import asyncio, importlib, inspect, json, sys
steps, data = json.load(sys.stdin)
for i, (module, name) in enumerate(steps):
    fn = importlib.import_module(module)
    for part in name.split('.'):
        fn = getattr(fn, part)
    data = fn(*data) if i == 0 and isinstance(data, list) else fn(data)
    if inspect.isawaitable(data):
        data = asyncio.run(data)
    print(json.dumps({"node": module+"."+name, "result": data}, default=str), flush=True)
"""


def job(files, mode, data, module="", function="", steps=None, binary=None, edges=None, send=None, parallel=False):
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        os.chmod(root, 0o755)
        binary = binary or {}
        if not 1 <= len(files)+len(binary) <= 10000 or files.keys() & binary.keys():
            raise ValueError()
        for name, code in {**files, **binary}.items():
            if not re.fullmatch(r'[^\\:\x00-\x1f]{1,500}', name) or any(
                    part in ('', '.', '..') or len(part.encode())>255 for part in name.split('/')):
                raise ValueError()
            dest = root / name
            dest.parent.mkdir(parents=True, exist_ok=True, mode=0o755)
            dest.write_bytes(base64.b64decode(code, validate=True) if name in binary else code.encode())
        cmd = ['-m','pytest','-q','-p','no:cacheprovider'] if mode=='test' else ['main.py']
        if mode in ('pipeline', 'script', 'suite', 'trace'):
            if mode == 'suite':
                if module and module not in files and not any(k.startswith(module+'/') for k in files):
                    raise ValueError()
                cmd = None  # Set after allocating the result descriptor.
            elif mode == 'script':
                if module not in files or not module.endswith('.py'):
                    raise ValueError()
                cmd = ['-m',module[:-3].replace('/','.')] if all(
                    p.isidentifier() for p in module[:-3].split('/')) else ['./'+module]
            else:
                if not steps or len(steps)>128:
                    raise ValueError()
                for mod, fn in steps:
                    path = mod.replace('.', '/')
                    if not all(x.isidentifier() for x in (mod+'.'+fn).split('.')) or (
                            path+'.py' not in files and path+'/__init__.py' not in files):
                        raise ValueError()
                cmd = ['-c', PIPELINE]
                data = [steps, data]
        executable = sys.executable
        if mode in ('node','node-suite'):
            executable = '/usr/local/bin/node'
            cmd = ['--max-old-space-size=256','--experimental-strip-types']
            if mode == 'node':
                if module not in files or not re.search(r'\.[cm]?[jt]s$', module):
                    raise ValueError()
                cmd.extend(['--','./'+module])
            else:
                tests = sorted('./'+p for p in files if 'node_modules' not in p.split('/') and re.search(r'(?:^|/)(?:test/.*|test|.*\.(?:test|spec))\.[cm]?[jt]s$', p))
                if not tests or len(tests)>1000:
                    raise ValueError()
                cmd.extend(['--test','--experimental-test-isolation=none','--test-reporter=/opt/studio-node.cjs','--',*tests])
        if mode == 'invoke':
            if module + '.py' not in files or not module.isidentifier() or not function.isidentifier():
                raise ValueError()
            cmd = ['-c', INVOKE, module, function]
        start = time.monotonic()
        with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as src, tempfile.TemporaryFile() as events:
            tracing=mode=='trace'
            if mode=='suite':
                cmd=['-I','-c','import sys, pytest; sys.path.insert(0, ".")\n'+SUITE,str(events.fileno()),module or '.',
                     'coverage' if isinstance(data, dict) and data.get('coverage') is True else 'plain']
            if tracing:
                cmd=['-c', Path(__file__).with_name('trace_job.py').read_text(), str(events.fileno())]
                data=[steps,edges or [],data[1],parallel]
            src.write(json.dumps(data).encode())
            src.seek(0)
            proc = subprocess.Popen(([executable,'-B'] if executable==sys.executable else [executable])+cmd,cwd=tmp,stdin=src,stdout=out,
                stderr=out,pass_fds=(events.fileno(),) if tracing or mode in ('suite','node-suite') else (),env={'STUDIO_RESULTS':str(events.fileno()),'PATH':'/usr/local/bin:/usr/bin:/bin','HOME':tmp,'PYTEST_DISABLE_PLUGIN_AUTOLOAD':'1',
                'PYTHONUTF8':'1','LANGFUSE_TRACING_ENABLED':'false'},preexec_fn=restrict,start_new_session=True)
            timeout=False
            try:
                if tracing:
                    offset=0
                    while True:
                        finished=proc.poll() is not None
                        chunk=os.pread(events.fileno(),512000-offset,offset)
                        if chunk:
                            offset+=len(chunk)
                            send(chunk)
                        if finished:
                            break
                        if time.monotonic()-start>24:
                            timeout=True
                            break
                        time.sleep(.03)
                else:
                    proc.wait(24)
            except subprocess.TimeoutExpired:
                timeout=True
            finally:
                try:
                    os.killpg(proc.pid,9)
                except ProcessLookupError:
                    pass
                proc.wait()
            out.seek(0)
            log=out.read(40000).decode(errors='replace')
            tests=None
            if mode in ('suite','node-suite'):
                events.seek(0)
                try:
                    tests=json.load(events)
                except (ValueError, OSError):
                    pass
            if mode=='node-suite' and (not tests or not tests.get('cases') or tests.get('excluded') or any(x!='passed' for x in tests['cases'].values())):
                return dict(tests=tests,exit_code=proc.returncode,ok=False,ms=round((time.monotonic()-start)*1000),log=log+'\nNode suite incomplete or failed',mode=mode)
            return dict(tests=tests,exit_code=proc.returncode,ok=proc.returncode==0 and not timeout,ms=round((time.monotonic()-start)*1000),
                        log='Timed out after 24 s' if timeout else log,mode=mode)


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            size=int(self.headers['Content-Length'])
            if not 0<size<=48000000 or self.path!='/run':
                raise ValueError()
            body=json.loads(self.rfile.read(size))
            streaming=body['mode']=='trace'
            if streaming:
                self.send_response(200)
                self.send_header('Content-Type','application/x-ndjson')
                self.end_headers()
            result=job(body['files'],body['mode'],body['input'],body.get('module',''),body.get('name',''),
                       body.get('steps'), body.get('binary'),body.get('edges'),self.wfile.write,body.get('parallel',False))
            if streaming:
                self.wfile.write((json.dumps(dict(kind='done',**result))+'\n').encode())
                return
            self.send_response(200)
            self.end_headers()
            self.wfile.write(json.dumps(result).encode())
        except (ValueError, KeyError, TypeError, OSError):
            if locals().get('streaming'):
                self.wfile.write(b'{"kind":"done","ok":false,"log":"Invalid trace input or project paths"}\n')
            else:
                self.send_error(400)


if __name__=='__main__':
    HTTPServer(('0.0.0.0',8080),Handler).serve_forever()

