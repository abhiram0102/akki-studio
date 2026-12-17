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
