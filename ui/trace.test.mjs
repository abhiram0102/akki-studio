import test from 'node:test'
import assert from 'node:assert/strict'
import {analyze,dependencies} from './repository.mjs'
import {callIndex,plan,reachable} from './trace.mjs'
const path='example.py'
const files={[path]:['def left(x): return x+1','def right(x): return x*2','def both(x): return left(x)+right(x)'].join('\n')}
const g=callIndex({[path]:dependencies(analyze(path,files[path]),files)})
const id=name=>path+':'+name
test('caller invokes both branches once',()=>{
 const all=reachable(g.nodes,[id('both')])
 assert.equal(all.size,3)
 assert.deepEqual(plan(g,all,[],false).steps,[['example','both']])
})
test('wire order and cycle rejection',()=>{
 const ids=['left','right','both'].map(id)
 const selected=new Set(ids)
 const wire=(a,b)=>({source:ids[a],target:ids[b]})
 const edges=[wire(1,2),wire(0,2)]
 assert.deepEqual(plan(g,selected,edges,true).edges,[[1,2],[0,2]])
 assert.throws(()=>plan(g,selected,[...edges,wire(2,0)],true))
})
import {nodeId,graphPacket,neighborhood} from './graphContext.mjs'

test('multi-hop context preserves direction, handles cycles and skips disconnected code',()=>{
 const project={
  'entry.py':'from middle import transform\ndef process(x): return transform(x)',
  'middle.py':'from storage import persist\ndef transform(x): return persist(x)',
  'storage.py':'from entry import process\ndef persist(x): return x\ndef other(x): return process(x)',
  'unrelated.py':'def persist(x): return 0'
 }
 const graph=callIndex(Object.fromEntries(Object.entries(project).map(([p,text])=>[p,dependencies(analyze(p,text),project)])))
 const packet=graphPacket(graph,project,'entry.py:process','persist')
 assert.deepEqual(packet.nodes.map((_,i)=>nodeId(packet,i)),['entry.py:process','middle.py:transform','storage.py:persist','storage.py:other'])
 assert.deepEqual(packet.nodes[2].slice(3),[1,'calls'])
 assert.deepEqual(packet.nodes[3].slice(3),[0,'called by'])
 assert.equal(packet.sources.some(s=>s.code.includes('def persist')),true)
 const wired=neighborhood(graph,'entry.py:process','persist',[{source:'storage.py:persist',target:'entry.py:process'}])
 assert.equal(wired.length,4)
 assert.equal(wired.find(n=>n.id==='storage.py:persist').via,'custom wire')
})

test('budget is measured on serialized data, including escapes, and uses current source',()=>{
 const original=files[path]
 const changed={[path]:original.replace('left(x)+right(x)','left(x)-right(x)')}
 const fresh=graphPacket(g,changed,id('both'),'right')
 assert.match(fresh.sources[0].code,/left\(x\)-right/)
 for(const budget of [160,320,600]){
  const data=graphPacket(g,{[path]:'"\\\n'.repeat(60)},id('both'),'right',{budget})
  assert.ok(JSON.stringify(data).length<=budget)
 }
 assert.throws(()=>graphPacket(g,files,id('both'),'right',{focus:'unknown'}))
 assert.throws(()=>graphPacket(g,files,id('both'),'right',{budget:1}))
})
test('long excerpts retain the return and mark the omitted region',()=>{
 const project={'long.py':'def calculate(x):\n'+'    x += 1\n'.repeat(150)+'    return round(x, 4)\n'}
 const graph=callIndex({'long.py':dependencies(analyze('long.py',project['long.py']),project)})
 const data=graphPacket(graph,project,'long.py:calculate','rounding',{budget:450})
 assert.equal(data.sources[0].partial,true)
 assert.match(data.sources[0].code,/omitted.*line \d+ resumes.*return round/s)
 assert.ok(JSON.stringify(data).length<=450)
})
