"""Runs only in the restricted project subprocess. No project import in the HTTP server."""
import asyncio
import threading
from concurrent.futures import ThreadPoolExecutor, wait, FIRST_COMPLETED
import dis
import importlib
import inspect
import itertools
import json
import os
import sys
import time
from graphlib import TopologicalSorter


def snapshot(x, depth=0):
    if type(x) in (int, bool, float, type(None)):
        if type(x) is float and not -float('inf') < x < float('inf'):
            return str(x)
        return x if not isinstance(x, int) or x.bit_length() < 512 else '<large integer>'
    if type(x) is str:
        return x[:240] + ('…' if len(x)>240 else '')
    if depth >= 3:
        return '<'+type(x).__name__+'>'
    if type(x) is dict:
        return {str(k)[:72] if type(k) in (str,int) else '<key>':
                '<redacted>' if type(k) is str and any(s in k.lower() for s in ('password','secret','token','authorization','api_key'))
                else snapshot(v,depth+1) for k,v in itertools.islice(x.items(),10)}
    if type(x) in (list,tuple,set,frozenset):
        return [snapshot(v,depth+1) for v in itertools.islice(x,10)]+(['…'] if len(x)>10 else [])
    return '<'+type(x).__name__+'>'


def bounded(x, limit=1500):
    try:
        value=snapshot(x)
        text=json.dumps(value,ensure_ascii=False)
        return value if len(text)<=limit else text[:limit]+'…'
    except Exception:
        return '<unavailable>'


class Recorder:
    def __init__(self, fd):
        self.fd=fd
        self.root=os.getcwd()+os.sep
        self.frames={}
        self.skipped=0
        self.serial=0
        self.start=time.perf_counter()
        self.bytes=0
        self.worker=threading.local()
        self.lock=threading.RLock()

    def emit(self, **event):
        event['at']=round((time.perf_counter()-self.start)*1000,2)
        line=(json.dumps(event,ensure_ascii=False)+'\n').encode('utf8','replace')
        if self.bytes+len(line)<460000 or event['kind']=='summary':
            os.write(self.fd,line)
            self.bytes+=len(line)
        else:
            self.skipped+=1

    def trace(self,frame,event,arg):
        if event=='call' and not frame.f_code.co_filename.startswith(self.root):
            return None
        with self.lock:
            return self._trace(frame,event,arg)

    def _trace(self,frame,event,arg):
        code=frame.f_code
        if event=='call':
            if not code.co_filename.startswith(self.root) or code.co_name.startswith('<'):
                return None
            if frame in self.frames:
                return self.trace
            file=code.co_filename[len(self.root):]
            name=code.co_qualname.replace('.<locals>.','.')
            caller=frame.f_back
            while caller and caller not in self.frames:
                caller=caller.f_back
            if self.serial>=220 or self.bytes>405000:
                self.skipped+=1
                return None
            self.serial+=1
            row=dict(id=self.serial,path=file,name=name,step=self.worker.step,worker=threading.current_thread().name,
                     parent=self.frames[caller]['id'] if caller else None,
                     line=code.co_firstlineno,site=caller.f_lineno if caller else None)
            self.frames[frame]={**row,'lines':[],'start':time.perf_counter()}
            self.emit(kind='call',args=bounded(frame.f_locals),**row)
            return self.trace
        row=self.frames.get(frame)
        if row is None:
            return None
        if event=='line':
            if len(row['lines'])<100:
                row['lines'].append(frame.f_lineno)
        elif event=='exception':
            row['exception']=arg[0].__name__
        elif event=='return':
            op=dis.opname[code.co_code[frame.f_lasti]]
            if op.startswith('YIELD'):
                return self.trace
            self.frames.pop(frame)
            err=row.pop('exception',None) if not op.startswith('RETURN') else None
            row.pop('exception',None)
            elapsed=round((time.perf_counter()-row.pop('start'))*1000,3)
            self.emit(kind='error' if err else 'return',value=err or bounded(arg),
                      ms=elapsed,locals=bounded(frame.f_locals,900),**row)
        return self.trace


def execute(steps, edges, data, recorder, parallel=False):
    deps={i:[] for i in range(len(steps))}
    for a,b in edges:
        if a not in deps or b not in deps or a==b or a in deps[b]:
            raise ValueError('Invalid branch connection')
        deps[b].append(a)
    scheduler=TopologicalSorter(deps)
    scheduler.prepare()
    outputs={}

    def invoke(i):
        mod, name=steps[i]
        fn=importlib.import_module(mod)
        for part in name.split('.'):
            fn=getattr(fn,part)
        parents=deps[i]
        if not parents:
            value=json.loads(json.dumps(data))
            args=value if isinstance(value,list) else [value]
        elif len(parents)==1:
            args=[outputs[parents[0]]]
        else:
            args=[outputs[k] for k in parents]
        recorder.worker.step=i
        sys.settrace(recorder.trace)
        try:
            result=fn(*args)
            if inspect.isawaitable(result):
                result=asyncio.run(result)
            return result
        finally:
            sys.settrace(None)
    with ThreadPoolExecutor(max_workers=4 if parallel else 1,thread_name_prefix="branch") as pool:
        pending={}
        while scheduler.is_active():
            for i in scheduler.get_ready():
                pending[pool.submit(invoke,i)]=i
            completed,_=wait(pending,return_when=FIRST_COMPLETED)
            for future in completed:
                i=pending.pop(future)
                outputs[i]=future.result()
                scheduler.done(i)
                print(json.dumps({'node':'.'.join(steps[i]),'result':bounded(outputs[i])},ensure_ascii=False),flush=True)


if __name__=='__main__':
    steps,edges,data,parallel=json.load(sys.stdin)
    recorder=Recorder(int(sys.argv[1]))
    try:
        execute(steps,edges,data,recorder,parallel)
    finally:
        recorder.emit(kind='summary',calls=recorder.serial,omitted=recorder.skipped)
