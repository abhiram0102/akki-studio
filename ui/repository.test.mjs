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

test('distinguish rendering, re-exporting, calling and literal HTTP matches',()=>{
 const files={
  'View.jsx':"import {Panel as Card} from './widgets.js'; import {apiRequest as send} from './request';\nexport function View(){send('GET','/orders');return <Card/>}",
  'widgets.tsx':'export function Panel(){return <div/>}',
  'barrel.js':"export {Panel} from './widgets.js'",
  'request.js':'export function apiRequest(method,url){return fetch(url,{method})}',
  'api.py':'@app.get("/orders")\ndef orders(): pass'
 }
 function rows(){
  const idx=Object.fromEntries(Object.keys(files).map(p=>[p,dependencies(analyze(p,files[p]),files)]))
  return connections(files,idx)
 }
 const links=rows()
 assert.deepEqual(links.map(e=>e.type).sort(),['call','import','import','re-export','render','route match'])
 assert.equal(links.find(e=>e.type==='render').dest.name,'Panel')
 assert.equal(links.find(e=>e.type==='route match').node.line,2)
 files['other.py']=files['api.py']
 assert.ok(!rows().some(e=>e.type==='route match'))
})

test('nested Vite projects use their own aliases and reject paths outside root',()=>{
 const files={
  'vite.config.js':'"@": path.resolve(import.meta.dirname, "client", "src"),\nroot: path.resolve(import.meta.dirname, "client"),',
  'client/src/utils.js':'','nested/src/utils.ts':'',
  'nested/vite.config.ts':'"@": path.resolve(import.meta.dirname, "src"),',
  'nested/src/index.ts':"import '@/utils'",'docs/sample.js':"import '@/utils'",
  'client/src/app.js':"import '@/utils'"
 }
 const idx=Object.fromEntries(Object.keys(files).map(p=>[p,dependencies(analyze(p,files[p]),files)]))
 assert.deepEqual(connections(files,idx).map(e=>e.to),['nested/src/utils.ts','client/src/utils.js'])
})

test('HTML entries resolve explicit local assets with source lines',()=>{
 const files={
  'client/index.html':'<!-- <script src="/src/main.jsx"></script> -->\n<script src="/src/main.jsx"></script>\n<script src="/browser/launch.js?v=3"></script>',
  'client/src/main.jsx':'','client/public/browser/launch.js':'',
  'client/public/browser/index.html':'<link rel="stylesheet" href="./style.css">',
  'client/public/browser/style.css':''
 }
 const idx=Object.fromEntries(Object.keys(files).map(p=>[p,dependencies(analyze(p,files[p]),files)]))
 assert.deepEqual(connections(files,idx).map(e=>[e.to,e.node.line]),[
  ['client/src/main.jsx',2],['client/public/browser/launch.js',3],['client/public/browser/style.css',1]
 ])
})

import {entryPath} from './projectRelations.mjs'
import {leads} from './relationReview.mjs'

function referenceRows(files){
 const index=Object.fromEntries(Object.keys(files).map(p=>[p,dependencies(analyze(p,files[p]),files)]))
 return connections(files,index)
}

test('separate literal documentation, suffixes, compose, npm and runtime dependencies',()=>{
 const files={
  'docs/notes.md':'[tool](../tools/check.js)\nnode "$ROOT/tools/check.js"\n[missing](./other.js)',
  'tools/check.js':'','package.json':'{\n"scripts": {\n"test": "node tools/check.js"\n}\n}',
  'compose.yml':'services:\n  worker:\n    build:\n      context: ./tools\n      dockerfile: Dockerfile.worker',
  'tools/Dockerfile.worker':'COPY check.js /app/check.js'
 }
 const rows=referenceRows(files)
 assert.deepEqual(rows.map(r=>r.type),['documentation','path suffix','script reference','build','copy'])
 assert.equal(rows[3].to,'tools/Dockerfile.worker')
 assert.deepEqual(entryPath(rows,'tools/check.js'),[])
})

test('find an entry path through dynamic imports, TS aliases and a forwarded HTTP method',()=>{
 const files={
  'index.html':'<script src="/main.js"></script>',
  'main.js':"import('./page.js?v=2')",
  'page.js':"import {api} from '@/client'; api.get('/profile')",
  'tsconfig.json':JSON.stringify({compilerOptions:{paths:{'@/*':['./lib/*']}}}),
  'lib/client.ts':'class ApiClient {get(endpoint){return this.request(endpoint,{method:"GET"})} request(url,options){return fetch(url,options)}} export const api = new ApiClient()',
  'backend.py':'@app.get("/profile")\ndef profile(): pass'
 }
 const rows=referenceRows(files)
 assert.deepEqual(entryPath(rows,'page.js').map(r=>r.to),['main.js','page.js'])
 assert.equal(rows.find(r=>r.type==='route match').detail,'GET /profile')
 files['lib/client.ts']=files['lib/client.ts'].replace('GET','POST')
 assert.equal(referenceRows(files).some(r=>r.type==='route match'),false)
})

test('review only names that exist with unique targets, independent of graph edges',()=>{
 const files={'docs/plan.md':'# Plan\nMaybe wire cache.py and user.py','a/cache.py':'','b/cache.py':'','app/user.py':''}
 const rows=leads(files,new Set(Object.keys(files)))
 assert.deepEqual(rows.map(r=>[r.source,r.target,r.line]),[['docs/plan.md','app/user.py',2]])
 assert.equal(referenceRows(files).length,0)
})
