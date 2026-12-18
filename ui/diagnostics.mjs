import {encodeProject} from './repository.mjs'

// Re-execute only failing cases in the isolated worker. Capture the original
// exception location, not object values, request bodies or exception messages.
const probe = `import json, os, sys, pytest
root = os.getcwd() + os.sep
seen = {}
locations = []
def track(frame,event,arg):
    if event == 'call':
        name = frame.f_code.co_filename
        if not name.startswith(root):
            return None
        path = name[len(root):]
        if os.path.basename(path).startswith('test_') or path.endswith('_test.py'):
            return None
        frame.f_trace_lines = False
    if event == 'exception':
        cls, exc, tb = arg
        if tb.tb_next is None and issubclass(cls, (NameError, TypeError, AttributeError, KeyError, IndexError, RuntimeError, OSError)):
            key = (frame.f_code.co_filename[len(root):],frame.f_lineno,cls.__name__)
            if key not in seen:
                seen[key] = True
                locations.append(key)
    return track
class Monitor:
    def pytest_runtest_call(self,item):
        sys.settrace(track)
    def pytest_runtest_teardown(self,item):
        sys.settrace(None)
cases = json.load(sys.stdin)['cases']
pytest.main(['-q','-p','no:cacheprovider','--',*cases],plugins=[Monitor()])
sys.settrace(None)
print('STUDIO_LOCATIONS',json.dumps(locations[:6]))
`
export async function diagnoseFailures(files,cases,execute,signal){
 const failed=Object.keys(cases||{}).filter(k=>cases[k]!=='passed'&&k.split('::')[0].endsWith('.py')&&Object.hasOwn(files,k.split('::')[0])).slice(0,5)
 if(!failed.length)return []
 let module='studio_exceptions.py'
 while(Object.hasOwn(files,module))module='_'+module
 const out=await execute({...encodeProject({...files,[module]:probe}),mode:'script',module,input:{cases:failed}},signal)
 const line=out.log?.split('STUDIO_LOCATIONS ').at(-1)
 try{
  return JSON.parse(line).filter(([path,n,type])=>Object.hasOwn(files,path)&&Number.isInteger(n)&&/^\w+Error$/.test(type)).slice(0,6)
 }catch{return []}
}
