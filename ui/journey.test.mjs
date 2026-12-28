import test from 'node:test'
import assert from 'node:assert/strict'
import {referenceAnswer,routeBetween,affected,extend,listChats,saveChat,deleteChat,helpPrompt} from './journey.mjs'
test('shortest directed path retains call sites and impact handles cycles',()=>{
 const [a,b,c,d]=Array.from({length:4},()=>({calls:[],incoming:[]}))
 function edge(caller,callee){const e={caller,callee};caller.calls.push(e);callee.incoming.push(e);return e}
 edge(a,b);edge(b,c);edge(b,a)
 const direct=edge(a,c)
 assert.deepEqual(routeBetween(a,c),[direct])
 assert.deepEqual(routeBetween(a,d),null)
 assert.deepEqual(routeBetween(a,a),[])
 assert.deepEqual(affected(c),[b,a])
})
test('history survives reopen, pin, rename, resume and delete without clearing other keys',()=>{
 const data=new Map([['other','keep']])
 const db={get length(){return data.size},key:i=>[...data.keys()][i],getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}
 const t=extend(null,{question:'Help'},'guide','Help')
 saveChat(db,{...t,pinned:true,title:'Saved'})
 saveChat(db,extend(null,{question:'Project'},'project','App'))
 const resumed=extend(listChats(db)[0],{question:'More'})
 saveChat(db,resumed)
 assert.equal(resumed.title,'Saved')
 assert.equal(listChats(db)[0].turns.length,2)
 deleteChat(db,t.id)
 assert.equal(listChats(db)[0].scope,'project')
 assert.equal(data.get('other'),'keep')
})
test('guide supplies relevant screen, documentation and bounded history',()=>{
 const prompt=helpPrompt({screen:'Map'},['expired','a','b','c','recent'],'How?')
 assert.match(prompt,/Around file/)
 assert.match(prompt,/recent/)
 assert.doesNotMatch(prompt,/expired/)
})

test('offline instructions distinguish help from model replies',()=>{
 assert.match(referenceAnswer('How do I follow a backend request?','Home'),/^Offline reference .*Requests captures/)
 assert.match(referenceAnswer('What can I do here?','Flow'),/check impact/)
})
import {runtimeSteps,eventTarget} from './runtime.mjs'
test('observed replay keeps browser consumption, call order and partial results distinct',()=>{
 const event={kind:'call',name:'read',line:20,ms:1,file:'a.py',info:'x: str'}
 const row={page:'App',method:'GET',caller:'app.js',status:200,elapsed:4}
 assert.equal(runtimeSteps(row).length,2)
 const steps=runtimeSteps({...row,report:{received:0,events:[event],limited:true,done:false,size:10,chunks:1},consumer:'json',outputType:'object',readMs:5})
 assert.deepEqual(steps.map(x=>x.title),['GET · App','Request body read by server','call · read','Trace truncated','Streaming','Browser · HTTP 200','Browser read · json'])
 assert.equal(eventTarget([{name:'read',line:3},{name:'read',line:20}],event).line,20)
})
