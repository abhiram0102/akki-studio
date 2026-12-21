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
 assert.deepEqual(edges.filter(e=>e.from==='main.py').map(e=>e.type).sort(),['call','call','import','import'])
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
import {team,assignment,permissions,handBack,updateAgent,recall,persistentMemory,releaseSpec} from './team.mjs'
import {calculate,inspectUI} from './agentTools.mjs'

test('specialists use isolated notes, shared summaries and revision-aware recall',()=>{
 const root=startRun('Build','Review SQLite concurrency')
 const a=assignment(root,'database','Identify the write model')
 const saved=updateAgent(a,{notes:[{revision:0,text:'private detail'}]})
 const next=handBack(saved,'SQLite serializes writes')
 const b=assignment(next,'operations','Estimate throughput')
 assert.equal(recall(b).notes.length,0)
 assert.ok(JSON.stringify(recall(b)).includes('serializes writes'))
 assert.ok(!JSON.stringify(recall(b)).includes('private detail'))
 const memory=structuredClone(persistentMemory(next))
 const resumed=assignment({...root,...memory},'database','Check indexes')
 assert.equal(recall(resumed).notes[0].text,'private detail')
 assert.throws(()=>assignment(resumed,'math','Capacity'))
 assert.throws(()=>assignment(root,'constructor','test'))
})
test('specialist permissions intersect mode and role',()=>{
 const tools=['read','write','patch','lookup','sql','calculate','release','pytest']
 const access=name=>permissions(assignment(startRun('Build','Project'),name,'Assess'),tools)
 assert.deepEqual(access('research'),['read','lookup'])
 assert.deepEqual(access('database'),['read','write','patch','sql','pytest'])
 assert.deepEqual(access('deployment'),['read','calculate','release','pytest'])
 assert.deepEqual(access('math'),['read','calculate'])
 for(const role of Object.keys(team))assert.deepEqual(permissions({active:role},['read']),['read'])
})
test('arithmetic checks reject execution and non-finite results',()=>{
 assert.equal(calculate('24*(8*60/15)'), '768')
 assert.throws(()=>calculate('Math.random()'))
 assert.throws(()=>calculate('1/0'))
})
test('check real JS syntax and release boundaries',()=>{
 const files={'requests.js':readFileSync('ui/requests.js','utf8'),...sources}
 assert.equal(JSON.parse(inspectUI(files,'requests.js')).syntaxChecked,1)
 const spec=JSON.stringify({health:'/health',replicas:2})
 assert.equal(releaseSpec('main.py:application',spec,files).entry,'main:application')
 assert.throws(()=>releaseSpec('missing:application',spec,files))
 assert.throws(()=>releaseSpec('main:application',JSON.stringify({health:'https://localhost/',replicas:5}),files))
})

import {design,nextFile,assignmentPrompt} from './blueprint.mjs'
test('plan validates dependencies, limits writers and retrieves connected signatures only',()=>{
 const files=[
  {path:'main.py',owner:'backend',purpose:'web app',needs:['python_studio.py']},
  {path:'python_studio.py',owner:'backend',purpose:'execution',needs:[]},
  {path:'test_api.py',owner:'tester',purpose:'test API',needs:['main.py']}
 ]
 const plan=()=>design(JSON.stringify({contract:'HTTP',files,journeys:[{outcome:'Validate input',test:'test_validation'}]}))
 const run={blueprint:plan(),staged:{},goal:'Studio'}
 assert.equal(nextFile(run).path,'python_studio.py')
 run.staged=sources
 assert.equal(nextFile(run).path,'test_api.py')
 const prompt=assignmentPrompt({...run,staged:{'python_studio.py':sources['python_studio.py']}},files[0],projectIndex(sources))
 assert.match(prompt,/install_python/)
 assert.ok(!prompt.includes('MODEL_HEADERS_FILE'))
 assert.ok(prompt.length<Object.values(sources).join('').length)
 files[0].needs.push('missing')
 assert.throws(plan)
 files[0].needs=[]
 files[1].owner='tester'
 assert.throws(plan)
 files[1].owner='backend'
 files[1].path='../run.py'
 assert.throws(plan)
})

import {evidence,revise} from './blueprint.mjs'
test('preserve real assertion differences before repetitive case IDs and reject ambiguous replacements',()=>{
 const log='> assert status == 200\nE  assert 404 == 200\napp.py:20: AssertionError\n'+'FAILED test_routes.py::test_home\n'.repeat(120)
 assert.match(evidence(log),/404 == 200/)
 assert.ok(evidence(log).length<400)
 assert.throws(()=>revise('foo foo',[{before:'foo',after:'new'}]))
 assert.equal(revise('a$b',[{before:'$b',after:'$&'}]),'a$&')
})

import {exceptionSite} from './blueprint.mjs'
test('separate a genuine exception site from an assertion failure',()=>{
 const files={'api/main.py':sources['main.py']}
 assert.equal(exceptionSite('api/main.py:5: AssertionError',files).type,'AssertionError')
 assert.equal(exceptionSite('api/main.py:5: AttributeError',files).path,'api/main.py')
 assert.equal(exceptionSite('outside.py:1: KeyError',files),null)
})

import {repairContext} from './blueprint.mjs'
test('a repair request retrieves matching source neighborhoods instead of resending a large file',()=>{
 const code=readFileSync('api/routers/provider.py','utf8').repeat(4)
 const packet=repairContext(code,'assistant MODEL_PROTOCOL')
 assert.ok(packet.includes('MODEL_PROTOCOL'))
 assert.ok(packet.length<=3200)
})

import {lockedCases} from './blueprint.mjs'
test('an assertion failure freezes regression inputs across subsequent edits',()=>{
 const run={staged:{'test_trace.py':readFileSync('worker/test_trace.py','utf8'),...sources}}
 const locked=lockedCases(run,'E AssertionError')
 assert.deepEqual(locked,['test_trace.py'])
 assert.deepEqual(lockedCases({...run,locked},'ok'),locked)
})

import {coverage} from './blueprint.mjs'
test('acceptance cases require named evidence including every parameter',()=>{
 const plan=[{test:'test_read'},{test:'test_save'},{test:'test_bad'}]
 const cases={'file.py::test_read':'passed','file.py::test_save_as':'passed','file.py::test_bad[a]':'passed','file.py::test_bad[b]':'incomplete'}
 assert.deepEqual(coverage(plan,cases).map(c=>c.status),['passed','missing','failed'])
})

import {manuals,remember,selectContext,documents,customize} from './artifacts.mjs'
test('load all Markdown profiles, select relevant handoffs, preserve tool boundaries and export evidence',()=>{
 assert.deepEqual(Object.keys(manuals).sort(),[...Object.keys(team),'supervisor'].sort())
 for(const [name,body] of Object.entries(manuals))assert.ok(customize(name,body)[name])
 assert.throws(()=>customize('database','bad structure'))
 const run=assignment(startRun('Build','Maintain persistence with SQLite'),'database','Check writes')
 const files={'api/routers/provider.py':readFileSync('api/routers/provider.py','utf8')}
 const r=remember({...run,target:'api/routers/provider.py',staged:files},{actor:'backend',tool:'write',path:'api/routers/provider.py',result:'SQLite persistence'})
 const packet=selectContext(r)
 assert.deepEqual(packet.refs,[1])
 assert.ok(packet.context.includes('transaction'))
 assert.ok(!packet.context.includes('MODEL_HEADERS_FILE'))
 const docs=documents(r)
 assert.ok(docs['REVIEW.md'].includes('SQLite persistence'))
 assert.ok(docs['changes/api/routers/provider.py.md'].includes('MODEL_HEADERS_FILE'))
 assert.ok(docs['agents/database.md'].includes('Check writes'))
 assert.ok(!docs['agents/database.md'].includes('MODEL_HEADERS_FILE'))
})

import {matchGuides} from './artifacts.mjs'
test('retrieve only relevant engineering guides within budget',()=>{
 assert.equal(matchGuides('RAG with hybrid search, reranker and SQLite')[0].id,'retrieval')
 assert.equal(matchGuides('transaction and database migration')[0].id,'storage')
 assert.equal(matchGuides('ordinary styling').length,0)
 assert.equal(matchGuides('tenant queue latency SQLite RAG').length,2)
})

test('TypeScript plans use Node acceptance cases',()=>{
 const blueprint={contract:'Normalize a concept before selecting its region.',entry:'',
  files:[{owner:'developer',path:'regions.mts',purpose:'regionForConcept',needs:[]},
         {owner:'tester',path:'regions.test.mts',purpose:'Check normalized labels',needs:['regions.mts']}],
  journeys:[{outcome:'Ignore case and whitespace',test:'test_normalize'}]}
 const raw=JSON.stringify(blueprint)
 const r={stack:'typescript',blueprint:design(raw,'typescript'),goal:blueprint.contract,staged:{}}
 assert.throws(()=>design(raw,'python'))
 const prompt=assignmentPrompt(r,r.blueprint.files[1],{edges:[]})
 assert.match(prompt,/node:test/)
 assert.match(prompt,/test_normalize/)
 assert.doesNotMatch(prompt,/pytest|WSGI/)
 assert.equal(coverage(blueprint.journeys,{'regions.test.mts::test_normalize':'passed'})[0].status,'passed')
})

import {sections,workingContext,inspectVerdict,recallTurns} from './workingContext.mjs'
test('long requirements survive section boundaries and preserve Unicode',()=>{
 const brief=(readFileSync('README.md','utf8')+'🧪\r\n').repeat(12).slice(0,160000)
 assert.equal(startRun('Plan',brief,'').goal,brief)
 assert.throws(()=>startRun('Plan',brief+'x',''))
 const chunks=sections(brief)
 assert.equal(chunks.join(''),brief)
 assert.ok(chunks.every(x=>x.length<=14000))
 assert.deepEqual(sections('a🧪b',2),['a','🧪','b'])
})
test('context includes connected source, preserves budget and excludes unrelated files',()=>{
 const index=projectIndex(sources)
 const run={focus:'main.py',target:'main.py',staged:{},active:'backend',blueprint:{files:[{path:'main.py',needs:['python_studio.py']}]}}
 const {content,refs}=workingContext(run,{...sources,'unrelated.txt':'unrelated'},index,15000)
 assert.ok(content.length<=15000)
 assert.ok(refs.some(r=>r.path==='python_studio.py'))
 assert.ok(!content.includes('unrelated.txt'))
 const revised=workingContext(run,{...sources,'main.py':'updated content'},index,350)
 assert.ok(revised.content.includes('updated content'))
})
test('source review rejects invented source, paths and unspecified checks',()=>{
 const sources={'routers/provider.py':readFileSync('api/routers/provider.py','utf8')}
 const d={path:'routers/provider.py',quote:'class Question(BaseModel):',failure:'invalid request',fix:'validate goal'}
 const raw=change=>JSON.stringify({checked:'question validation',defects:[{...d,...change}]})
 assert.equal(inspectVerdict(raw({}),sources).defects.length,1)
 assert.throws(()=>inspectVerdict(raw({quote:'class Nonexistent:'}),sources))
 assert.throws(()=>inspectVerdict(raw({path:'missing.py'}),sources))
 assert.throws(()=>inspectVerdict('{"defects":[]}',sources))
})

test('history budgets retain both a relevant older requirement and the latest turn',()=>{
 const turns=['inventory rollback','color','navigation','keyboard','plan'].map(question=>({question,answer:'Discuss '+question+' requirements.'}))
 const text=recallTurns(turns,'rollback',190)
 assert.ok(text.length<=190)
 assert.deepEqual(JSON.parse(text).map(([q])=>q),['inventory rollback','plan'])
})

import {failureKey} from './blueprint.mjs'
test('repair comparisons ignore worker paths and time while keeping assertion differences',()=>{
 const first='FAIL or incomplete · 400 ms\nFAIL x.test.mts::boundary\nAssertionError [ERR_ASSERTION]: 10 !== 11\n    at file:///tmp/tmpabcdef/x.test.mts:7:1'
 const again=first.replace('400','450').replace('tmpabcdef','tmp5432')
 assert.equal(failureKey(first),failureKey(again))
 assert.equal(failureKey('<--- Last few GCs --->\n[18:0x865]'),failureKey('FATAL ERROR: JS heap out of memory'))
 assert.notEqual(failureKey(first),failureKey(again.replace('11','12')))
})

import {project,fingerprint} from './harnessStream.mjs'
import {analyze,dependencies} from './repository.mjs'
test('repair graph uses relative paths, omits protected files and binds approval to source',async()=>{
 const files=Object.fromEntries(Object.entries(sources).map(([p,v])=>['api/'+p,v]))
 files['api/.env']='MODEL_KEY=secret'
 const index=Object.fromEntries(Object.entries(files).map(([p,v])=>[p,dependencies(analyze(p,v),files)]))
 const graph=projectIndex(sources).graph
 const build=project(files,index,{edges:[]},{path:'api/main.py',id:'api/main.py'},null)
 assert.equal(build.files['api/.env'],undefined)
 assert.ok(build.links.some(([a,b])=>a==='api/main.py'&&b==='api/python_studio.py'))
 const id=await fingerprint(files,'api/')
 assert.notEqual(id,await fingerprint({...files,'api/main.py':'changed'},'api/'))
 assert.equal(id,await fingerprint({...files,'api/.env':'updated'},'api/'))
 assert.ok(graph.nodes.size>0)
})

import {usage,paired} from './benchmarkStats.mjs'

test('benchmark measures complete pairs and counts the critic',()=>{
 const single={arm:'single',case:'a',calls:[{tokens:100,completion_tokens:20}]}
 const team={arm:'team',case:'a',calls:[{tokens:50,completion_tokens:10},{tokens:10,completion_tokens:20}]}
 assert.deepEqual(paired([single,team,{...team,case:'b'}]),{count:1,input:-40,total:-25})
 assert.equal(usage([team]).total,90)
 assert.equal(paired([single,{...team,calls:[]}]).input,null)
 assert.equal(paired([single,{...team,calls:[{tokens:70}]}]).total,null)
 assert.equal(paired([single,{...team,source:'different'}]).count,0)
})
