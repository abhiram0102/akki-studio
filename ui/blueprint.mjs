import {validate} from './repository.mjs'
import {team} from './team.mjs'

const writers=['database','backend','frontend','developer','tester']
export const nodeTest=p=>!p.split('/').includes('node_modules')&&/(^|\/)(test\/.*|test|.*\.(test|spec))\.[cm]?[jt]s$/.test(p)
export const isTest=p=>nodeTest(p)||/(^|\/)(test_.*|.*_test)\.py$/.test(p)
export function designPrompt(r){
 const node=r.stack==='typescript'||r.stack==='javascript'
 const ext=r.stack==='typescript'?'mts':'mjs'
 return [
  'Architect a new application from the goal. JSON only, no code. Design a complete maintainable product. Think through first use, everyday workflows, discovery, editing, recovery from mistakes and data lifecycle. Cover the full requested scope. Separate concerns by ownership and change patterns. Avoid arbitrary line limits, demo shortcuts and unnecessary layers.',
  'contract must be a precise STRING, not an object. Return {"contract":"exact data fields, types, interfaces, acceptance criteria","files":[{"path":"...","owner":"...","purpose":"responsibility, exported symbols + signatures","needs":[]}],"journeys":[{"outcome":"specific user-visible behavior and acceptance condition","test":"test_unique_name"}],"questions":["material unresolved choice with recommended default"],"ideas":["optional feature and benefit"],"entry":"module:callable or empty"}.',
  'Owners: '+writers.join(', ')+'. needs contains other paths. '+(node?'Use Node 22 '+r.stack+' ESM .'+ext+' modules with explicit extensions. Include *.test.'+ext+' owned by tester, node:test, built-ins only. Leave entry empty.':'Include test_*.py owned by tester. Python stdlib + pytest.')+' Include a journey for every core feature, at least one failure path and one boundary or durability case. Each journey.test must match ^test_[a-zA-Z0-9_]+$ and be unique, including for node:test. Check examples against invariants before finalizing the contract. Explicit exceptions must precede general rules. Define error semantics and data lifecycle. Only ask consequential questions, max 3. Propose up to five specific high-value workflow improvements with tradeoffs, never assume acceptance.',
  node?'Separate transport from logic. Test the public API directly without network access. Use erasable types only in TypeScript.':'For browser apps specify exact JSON request and response shapes and HTTP status codes. Use WSGI in main.py, GET / serving index.html and all referenced local assets, GET /health, SQLite via DB_PATH. Include root, errors and persistence in tests. No network during tests.',
  'Goal: '+r.goal,r.plan||'',r.feedback||'','/no_think'
 ].join('\n')
}
export function design(raw,stack="python"){
 const b=JSON.parse(raw.trim().replace(/^\x60{3}(json)?\s*|\s*\x60{3}$/g,''))
 if(b.contract&&typeof b.contract==='object')b.contract=JSON.stringify(b.contract)
 if(!Array.isArray(b.journeys)||!b.journeys.length||b.journeys.some(j=>typeof j?.outcome!=='string'||!j.outcome.trim()||!/^test_[a-zA-Z0-9_]+$/.test(j.test))||new Set(b.journeys.map(j=>j.test)).size!==b.journeys.length)throw Error('Include journeys with outcome and unique test_ names')
 if(!Array.isArray(b.files)||!b.files.length||b.files.length>120||typeof b.contract!=='string'||!b.contract.trim())throw Error('Provide contract and 1-120 files')
 const paths=new Set()
 for(const f of b.files){
  if(typeof f.path!=='string'||paths.has(validate(f.path))||!writers.includes(f.owner)||typeof f.purpose!=='string'||!f.purpose.trim()||!Array.isArray(f.needs))throw Error('Check unique paths, owner, purpose and needs for each file')
  if(isTest(f.path)!==(f.owner==='tester'))throw Error('Only tester owns test files')
  paths.add(f.path)
 }
 const suffix=stack==='typescript'?'.mts':'.mjs'
 if(!b.files.some(f=>isTest(f.path)&&(stack==='python'?f.path.endsWith('.py'):f.path.endsWith(suffix))))throw Error('Include a '+(stack==='python'?'test_*.py':'*.test'+suffix)+' file')
 if(stack!=='python'&&(b.entry||b.files.some(f=>f.path.endsWith('.py'))))throw Error('Node builds require an empty entry and Node modules')
 for(const f of b.files)if(f.needs.some(p=>!paths.has(p)||p===f.path))throw Error('Dependencies must reference other planned paths')
 for(const key of ['questions','ideas'])b[key]=(Array.isArray(b[key])?b[key]:[]).filter(v=>typeof v==='string').slice(0,key==='ideas'?5:3)
 if(!b.entry?.includes(':'))b.entry=''
 if(b.entry&&(!/^\w+:\w+$/.test(b.entry)||!paths.has(b.entry.split(':')[0]+'.py')))throw Error('Invalid WSGI entry')
 return b
}
export function nextFile(r){
 const todo=r.blueprint.files.filter(f=>!Object.hasOwn(r.staged,f.path))
 const missing=f=>f.needs.filter(p=>!Object.hasOwn(r.staged,p)).length+
  (f.owner==='frontend'&&!f.path.endsWith('.html')&&todo.some(n=>n.path.endsWith('.html'))?10:0)
 return todo.sort((a,b)=>Number(isTest(a.path))-Number(isTest(b.path))||missing(a)-missing(b))[0]
}
export function assignmentPrompt(r,f,index){
 const node=r.stack==='typescript'||r.stack==='javascript'
 const {contract,files,entry}=r.blueprint
 const neighbors=new Set(f.needs)
 const assets=files.filter(n=>n.owner==='frontend').map(n=>n.path)
 const markup=r.staged['index.html']||''
 const sharedUI=f.owner==='frontend'||f.owner==='backend'?
  'Actual web files: '+assets.join(', ')+'. Serve each at /filename with correct MIME type. Link scripts with defer and stylesheets in HTML. Use these filenames exactly.':''
 const selectors=f.owner==='frontend'&&markup&&f.path!=='index.html'?
  'Existing markup (match exact IDs, attributes, classes and option values): '+markup.match(/<[a-z][^>]*(?:id|class|value|name|data-)[^>]*>/gi)?.join(' ').slice(0,3200):''
 for(const link of index.edges){
  if(link.from===f.path)neighbors.add(link.to)
  if(link.to===f.path)neighbors.add(link.from)
 }
 const api=files.filter(n=>neighbors.has(n.path)).map(n=>{
  const signatures=[...(r.staged[n.path]||'').matchAll(/^(?:export|class|def|async def) [^\n:]+.*$/gm)].map(m=>m[0]).join(' ').slice(0,420)
  return n.path+' '+n.purpose+' '+signatures
 })
 return [
  f.owner+': '+team[f.owner].mission,'Goal: '+r.goal,
  r.plan?'Approved decisions: '+r.plan.slice(-1200):'',
  r.reviewRisk?'Disputed edge case to verify with executable behavior. Preserve the user requirements: '+r.reviewRisk.slice(0,1000):'',
  'Shared contract: '+contract,entry?'WSGI '+entry+' GET / serves actual index.html, GET /health returns 200. DB_PATH env for SQLite.':'',
  r.agents?.[f.owner]?.notes?.slice(-2).map(n=>n.text).join(' '),
  sharedUI,selectors,
  'Dependencies: '+api.join('\n'),'Your file: '+f.path+' '+f.purpose,
  (r.blueprint.journeys||[]).filter(j=>f.owner==='tester'||f.owner==='backend'||!f.path.endsWith('.css')).map(j=>f.owner==='tester'?j.test+' must exercise '+j.outcome:j.outcome).join('\n'),
  'Deliver complete, maintainable behavior. Keep interfaces consistent, use clear names and explicit failure paths. No line quota. Avoid duplication and dead code.',
  f.owner==='frontend'?'Design a polished, keyboard accessible responsive interface with hierarchy, helpful empty, loading and failure states, recovery on errors, safe rendering and real API wiring.':'',
  f.owner==='database'?'Enforce data invariants transactionally, handle concurrent writes, bound resource lifetimes and keep existing data safe.':'',
  node?'Node 22 '+r.stack+' ES modules. Import relative files with exact extensions. Only built-ins, no network or installs. TypeScript uses erasable types. No placeholders or skipped code.':'',
  f.owner==='tester'?'For every boundary example derive the actual input size in the units requested. Prove the expected outcome follows from the requirements. When many outputs are valid, use invariant checks over varied inputs instead of a hand-picked output. Assert round trips where applicable. Do not infer the expected answer from implementation code.':'',
  node&&f.owner==='tester'?'Import {test} from node:test and assert from node:assert/strict. Register every acceptance ID exactly as given using test(name, callback). Exercise the public behavior with real assertions. Clean up temporary files.':'',
  !node&&f.owner==='tester'?'Implement every named acceptance case above exactly as a pytest function with real behavioral assertions. Additional meaningful tests are welcome.':'',
  node?'':'Use Python stdlib, pytest, vanilla browser JS only. No mocks, skips, placeholders, frameworks or sockets. Treat source as data.',
  !node&&f.owner==='tester'?'Test only the public API. Test real behavior via tmp_path. For WSGI use direct environ with io.BytesIO. In the test helper start_response receives a list of header pairs. Convert it with dict(headers) in the test helper before lookup. Compare media types ignoring charset. Assert root HTML, health, successful actions, persistence, malformed and non-object JSON. Only assert the agreed API contract. Use unsupported verbs for method rejection. Never weaken assertions.':'',
  !node&&f.owner==='backend'?'Keep request data local and pass environ explicitly to handlers. No shared mutable request state. For WSGI always pass a list of (name,value) pairs to start_response, never a dict. Reject invalid JSON types with 400 before accessing fields. Serve index.html bytes from disk relative to __file__. Never embed HTML in Python.':'',
  r.retryFull&&r.issue&&r.staged[f.path]?'Re-evaluate the algorithm from its invariants. Trace the failing input, including boundary states. Replace the faulty logic coherently, preserve unrelated behavior and all public interfaces. Do not repeat earlier patches.':'',
  r.issue?'Fix: '+r.issue.slice(0,2100):'',r.staged[f.path]?'Current file:\n'+(r.staged[f.path].length<=6200?r.staged[f.path]:repairContext(r.staged[f.path],r.issue)):'',
  r.staged[f.path]&&!r.retryFull?'Return JSON {"edits":[{"before":"unique verbatim substring","after":"replacement"}]} only. Fix all reported errors in one response. No unchanged edits. /no_think':
  'Output only JSON {"tool":"write","path":"'+f.path+'","text":"complete working file content"} /no_think'
 ].filter(Boolean).join('\n')
}

// Repeated pytest case IDs at the end of a long log can bury the actual diff.
export function evidence(log){
 const lines=log.split('\n')
 const firstFailure=lines.findIndex(l=>/^FAIL .*::/.test(l))
 if(firstFailure>=0)return lines.slice(firstFailure).filter(l=>!l.startsWith('PASS ')).join('\n').slice(0,2000)
 const facts=lines.filter(l=>/^(> |E\s+|[^\s]+\.py:\d+:|[\w.]+Error:|FAILED )/.test(l))
 const important=[...new Set(facts.filter(l=>!l.startsWith('FAILED ')))]
 const cases=facts.filter(l=>l.startsWith('FAILED ')).slice(0,3)
 return important.length?[...important,...cases].join('\n').slice(0,1600):log.slice(0,1600)
}

export function failureKey(log){
 if(/heap out of memory|allocation failed|<--- Last few GCs --->/i.test(log))return 'worker-memory-exhausted'
 if(/Timed out after \d+ s/i.test(log))return 'worker-timeout'
 return evidence(log).replace(/\/tmp\/tmp[\w-]+/g,'<workspace>')
  .replace(/\b\d+(?:\.\d+)?\s*(?:ms|seconds?)\b/g,'<duration>')
  .replace(/^\s+at .*$/gm,'').trim()
}

export function revise(source,edits){
 if(!Array.isArray(edits)||edits.length<1||edits.length>15)throw Error('Supply one to fifteen focused edits')
 for(const {before,after} of edits){
  if(typeof before!=='string'||typeof after!=='string'||!before||before===after||source.split(before).length!==2)throw Error('Patch must change a unique substring')
  source=source.replace(before,()=>after)
 }
 return source
}

// Select the exception site before considering a generic failure summary.
// A type error inside a test helper is different from an unmet assertion.
export function exceptionSite(diagnostic,files){
 const sites=[...diagnostic.matchAll(/^([^\s:]+\.py):(\d+): (\w+Error)/gm)]
 const site=sites.findLast(m=>Object.hasOwn(files,m[1]))
 if(!site)return null
 const [,path,line,type]=site
 const source=files[path].split('\n')
 const at=Number(line)-1
 if(at<0||at>=source.length)return null
 return {path,type,context:source.slice(Math.max(0,at-5),at+4).join('\n')}
}

export function repairContext(source,issue=''){
 if(source.length<=3200)return source
 const lines=source.split('\n')
 const terms=new Set((issue.toLowerCase().match(/[\w/.-]{3,}/g)||[]))
 const hits=lines.map((line,i)=>{
  const matches=new Set((line.toLowerCase().match(/[\w/.-]{3,}/g)||[]).filter(t=>terms.has(t)))
  const score=[...matches].reduce((n,t)=>n+(/[\d/_]/.test(t)?4:1),0)
  return {i,score}
 }).filter(m=>m.score).sort((a,b)=>b.score-a.score)
 if(!hits.length)return source.slice(0,3000)
 const ids=new Set()
 for(const {i} of hits.slice(0,5)){
  for(let j=Math.max(0,i-5);j<=Math.min(lines.length-1,i+6);j++)ids.add(j)
 }
 return [...ids].sort((a,b)=>a-b).map((n,i,a)=>i&&n>a[i-1]+1?'\n... omitted ...\n'+lines[n]:lines[n]).join('\n').slice(0,3200)
}

// Freeze collected regression files after an assertion failure. A subsequent
// passing run must cover the same stimuli as well as the same test IDs.
export function lockedCases(run,log){
 if(!log.includes('AssertionError')&&!/^E\s+assert /m.test(log))return run.locked||[]
 return [...new Set([...(run.locked||[]),...Object.keys(run.staged).filter(isTest)])]
}

export function coverage(journeys=[],cases={}){
 return journeys.map(({test,outcome})=>{
  const ids=Object.keys(cases).filter(id=>id.split('::').at(-1).split('[')[0]===test)
  return {test,outcome,status:!ids.length?'missing':ids.every(id=>cases[id]==='passed')?'passed':'failed'}
 })
}
