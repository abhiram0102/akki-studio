import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {eligible,projectIndex,startRun,work} from './harness.mjs'
import {gitStream} from './gitStream.mjs'
import {graphPacket} from './graphContext.mjs'

const sources=Object.fromEntries(['main.py','python_studio.py','request_trace.py'].map(path=>[path,readFileSync('api/'+path,'utf8')]))
test('index the shipped API and constrain graph retrieval',()=>{
 const {graph,edges}=projectIndex(sources)
 assert.equal(edges.filter(e=>e.from==='main.py').length,2)
 const packet=graphPacket(graph,sources,'python_studio.py:install_python','worker',{budget:1400})
 assert.ok(packet.sources.length)
 assert.ok(JSON.stringify(packet).length<=1400)
})
test('exclude credentials and binary blobs',()=>{
 for(const path of ['.git/config','x/.env.local','id_ed25519','credentials.json','a/key.pem'])assert.equal(eligible(path,'x'),false)
 assert.equal(eligible('ok.py','-----BEGIN PRIVATE KEY-----'),false)
 assert.equal(eligible('image',new Uint8Array()),false)
})
test('a zero budget checkpoints without inference or execution',async()=>{
 const job=startRun('Build','Inspect imports')
 const paused=await work(job,sources,{budget:0})
 assert.equal(paused.status,'paused')
 assert.equal(paused.calls,0)
 assert.equal(paused.verified,false)
})
test('Git imports exactly the selected sources and revision, including Unicode',()=>{
 const dir=mkdtempSync(join(tmpdir(),'studio-git-'))
 const git=(args,options={})=>execFileSync('git',args,{cwd:dir,encoding:'utf8',...options})
 try{
  git(['init','-q'])
  const source=readFileSync('worker/trace_job.py','utf8')
  const stream=gitStream({...sources,'.env':'private'},{'worker/trace_job.py':source},{name:'Studio Tests',email:'test@example.invalid',message:'Include worker'},1)
  git(['fast-import','--quiet'],{input:stream})
  assert.equal(git(['rev-list','--count','--all']).trim(),'2')
  assert.equal(git(['show','studio/review-1:worker/trace_job.py']),source)
  assert.ok(!git(['ls-tree','-r','--name-only','studio/review-1']).includes('.env'))
 }finally{rmSync(dir,{recursive:true,force:true})}
})
import {checkSuite,decodeAction} from './harness.mjs'
test('the release gate rejects missing, excluded and unreported tests',()=>{
 const passed={ok:true,tests:{cases:{'test_main.py::test_cli_success':'passed'},excluded:0}}
 const first=checkSuite([],passed)
 assert.ok(first.ok)
 assert.equal(checkSuite(first.required,{ok:true,log:'99 passed'}).ok,false)
 assert.equal(checkSuite(first.required,{ok:true,tests:{cases:{replacement:'passed'}}}).ok,false)
 assert.equal(checkSuite([],{ok:true,tests:{...passed.tests,excluded:1}}).ok,false)
 assert.equal(checkSuite([],{ok:true,tests:{cases:{example:'incomplete'}}}).ok,false)
 assert.equal(checkSuite([],{...passed,ok:false}).ok,false)
})
test('accept one native Qwen action and reject ambiguous multi-action output',()=>{
 const call='<tool_call>\n<function=read>\n<parameter=path>\nmain.py\n</parameter>\n<parameter=text>\n1\n</parameter>\n</function>\n</tool_call>'
 assert.deepEqual(decodeAction(call),{tool:'read',path:'main.py',text:'1'})
 assert.equal(decodeAction(call+call),undefined)
})
