import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {extract,resolveEdges,changedPaths,bucket} from './workspaceGraph.mjs'

test('Studio cross-file declarations and imports preserve line evidence',async()=>{
 const path='ui/Workspace.jsx'
 const text=await readFile(path,'utf8')
 const result=extract(path,text)
 const entries=new Set([path,'ui/repository.mjs','ui/workspaceGraph.mjs','ui/workspace.css'])
 const links=resolveEdges(path,result.imports,entries)
 assert.deepEqual(links.map(([p])=>p),['ui/repository.mjs','ui/workspaceGraph.mjs'])
 for(const [p,n] of links)assert.ok(text.split('\n')[n-1].includes(p.slice(3)))
 assert.ok(result.symbols.some(([symbol])=>symbol==='Workspace'))
 entries.delete('ui/repository.mjs')
 assert.equal(resolveEdges(path,result.imports,entries).length,1)
})
test('resolve real Python package imports without external guesses',async()=>{
 const path='api/harness/supervisor.py'
 const text=await readFile(path,'utf8')
 const {imports,symbols}=extract(path,text)
 const entries=new Set([path,'api/harness/evidence.py','api/harness/investigation.py'])
 assert.ok(symbols.some(([name])=>name==='supervisor'))
 assert.deepEqual(resolveEdges(path,imports,entries).map(([p])=>p).sort(),['api/harness/evidence.py','api/harness/investigation.py'])
})
test('incremental scan tracks modification, notifications, removal and rename',()=>{
 const records=new Map(['A.py','B.ts','C.py','D.jsx'].map(p=>[p,{stamp:'20:1'}]))
 const files=new Map([['A.py','20:1'],['B.ts','20:2'],['C.py','20:1'],['E.jsx','20:1'],['asset.zip','900:2']])
 assert.deepEqual(changedPaths(records,files,new Set(['C.py'])),{changed:['B.ts','C.py','E.jsx'],removed:['D.jsx']})
 for(const p of files.keys())assert.ok(bucket(p)>=0&&bucket(p)<64)
})
