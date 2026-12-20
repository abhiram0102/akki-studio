import test from 'node:test'
import assert from 'node:assert/strict'
import {analyze,dependencies,flatten,renamePlan,readRepo,pack,validate,encodeProject} from './repository.mjs'

export const fixture={
 'metrics/__init__.py':'',
 'metrics/scale.py':"from pathlib import Path\n\ndef scale(state):\n    factor = Path('assets/scale.bin').read_bytes()[1]\n    return {'value': state['n'] * factor}\n",
 'metrics/report.py':"from .scale import scale\n\ndef report(state):\n    return {'total': state['value']+1}\n\ndef full(state):\n    return report(scale(state))\n",
 'assets/scale.bin':new Uint8Array([0,7,255,90]),
 'test_calc.py':"from metrics.report import full\n\ndef test_total():\n    assert full({'n':6}) == {'total':43}\n",
 'web/summary.ts':"export function format(amount: number) {return String(amount)}"
}
test('ZIP preserves folders and bytes',async()=>{
 const archive=pack(fixture)
 const result=await readRepo([{name:'project.zip',size:archive.length,arrayBuffer:async()=>archive.buffer.slice(archive.byteOffset,archive.byteOffset+archive.byteLength)}])
 assert.deepEqual({...result},fixture)
 assert.equal(encodeProject(result).binary['assets/scale.bin'],'AAf/Wg==')
})
test('relative import and direct calls rename together',()=>{
 const index=Object.fromEntries(Object.entries(fixture).map(([p,t])=>[p,dependencies(analyze(p,t),fixture)]))
 const fn=index['metrics/scale.py'].children.find(n=>n.kind==='function')
 const plan=renamePlan(index,fixture,fn,'convert')
 assert.match(plan['metrics/scale.py'],/def convert/)
 assert.match(plan['metrics/report.py'],/from \.scale import convert/)
 assert.match(plan['metrics/report.py'],/report\(convert\(state\)\)/)
 assert.ok(flatten(index['web/summary.ts']).some(n=>n.kind==='call'&&n.name==='String'))
})
test('reject unsafe paths',()=>{
 for(const path of ['../app.py','/etc/hosts','a\\b','a/../b','C:/a','__proto__'])assert.throws(()=>validate(path))
})
import {connections} from './connections.mjs'
test('new imports, changed routes and removed targets update evidence on cached nodes',async()=>{
 const upload=async(name,source)=>readRepo([{name,arrayBuffer:async()=>new TextEncoder().encode(source).buffer}])
 const files=await upload('jobs/start.py','from helper import send')
 const first=analyze('jobs/start.py',files['jobs/start.py'])
 function edges(){
  const index=Object.fromEntries(Object.entries(files).map(([p,v])=>[p,dependencies(p==='jobs/start.py'?first:analyze(p,v),files)]))
  return connections(files,index)
 }
 assert.equal(edges().length,0)
 Object.assign(files,await upload('jobs/helper.py','def send():\n    requests.post("/submit")'))
 assert.equal(edges()[0].to,'jobs/helper.py')
 files['service.py']='@app.post("/submit")\ndef receive(): pass'
 assert.equal(edges().find(e=>e.type==='route match').node.line,2)
 files['other.py']=files['service.py']
 assert.equal(edges().length,1)
 delete files['other.py']
 files['service.py']=files['service.py'].replace('post','get')
 assert.equal(edges().length,1)
 delete files['jobs/helper.py']
 assert.equal(edges().length,0)
 assert.equal(first.children[0].target,undefined)
})
test('JS imports and literal requests resolve without scanning comments',()=>{
 const files={'web.jsx':"import './style.css'; fetch('/ping')",'style.css':'','api.py':'@app.get("/ping")\ndef ping(): pass','docs.py':'# requests.get("/ping")'}
 const idx=Object.fromEntries(Object.keys(files).map(p=>[p,dependencies(analyze(p,files[p]),files)]))
 assert.deepEqual(connections(files,idx).map(e=>e.to),['style.css','api.py'])
})
import {sourceFlow} from './sourceFlow.mjs'
test('follow HTTP through a Python generator into an imported service and back to a Vite parser',()=>{
 const files={
  'vite.config.js':'"@": path.resolve(import.meta.dirname, "web", "src"),',
  'web/src/page.js':"import {decode} from '@/stream'; async function send(){const r=await fetch('/events',{method:'POST'});return decode(r)}",
  'web/src/stream.js':'export function decode(r){return r.body}',
  'api.py':'@app.post("/events")\nasync def events():\n    from services import data\n    def gen():\n        yield data.read()\n    return gen()',
  'services/data.py':'def read(): return 42'
 }
 const idx=Object.fromEntries(Object.keys(files).map(p=>[p,dependencies(analyze(p,files[p]),files)]))
 const [route]=sourceFlow(files,idx).routes
 assert.equal(route.caller.calls[0].callee.node.path,'web/src/stream.js')
 const gen=route.callee.calls[0].callee
 assert.equal(gen.outputs[0].kind,'yield')
 assert.equal(gen.calls[0].callee.node.path,'services/data.py')
 assert.equal(gen.calls[0].callee.incoming[0].caller,gen)
})
test('bare yield is legal, malformed syntax still produces a warning',()=>{
 for(const tail of ['\n','\r\n',' # pause\n'])assert.equal(analyze('gen.py','def gen():\n    yield'+tail).warning,undefined)
 assert.ok(analyze('bad.py','def gen():\n    yield (\n').warning)
})

test('Explore Studio connects the API entry point to the active Python graphs',async()=>{
 const {build}=await import('esbuild')
 const bundle=await build({entryPoints:['ui/studioSources.mjs'],bundle:true,write:false,format:'esm',loader:{'.py':'text'}})
 const {studioSources:files}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
 const index=Object.fromEntries(Object.entries(files).map(([p,v])=>[p,dependencies(analyze(p,v),files)]))
 const edges=connections(files,index)
 for(const [from,to] of [
  ['main.py','routers/team.py'],['main.py','routers/assistant.py'],['main.py','routers/benchmark.py'],
  ['routers/team.py','harness/supervisor.py'],['harness/supervisor.py','harness/agents.py'],
  ['harness/agents.py','routers/provider.py'],['routers/assistant.py','harness/graph.py']
 ])assert.ok(edges.some(e=>e.from===from&&e.to===to),from+' → '+to)
})
