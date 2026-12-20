import RepairPanel from './RepairPanel.jsx'
import AgentArtifacts from './AgentArtifacts.jsx'
import {remember,manuals} from './artifacts.mjs'
import React,{useEffect,useRef,useState} from 'react'
import {createPatch} from 'diff'
import {api} from './api.mjs'
import {assignment,persistentMemory,team} from './team.mjs'
import {eligible,startRun,work} from './harness.mjs'
import {gitStream} from './gitStream.mjs'
import Landscape from './Landscape.jsx'

function releaseBundle(files,run){
 const source=Object.fromEntries(Object.entries({...files,...run.staged}).filter(([p,v])=>eligible(p,v)))
 const data={...run.release,files:source}
 const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}))
 const link=document.createElement('a')
 link.href=url;link.download='studio-release.json';link.click()
 setTimeout(()=>URL.revokeObjectURL(url),30000)
}

function ExportHistory({files,run}){
 function exportChanges(){
  const changes=Object.entries(run.staged).map(([path,after])=>({path,before:files[path]??null,after}))
  const url=URL.createObjectURL(new Blob([JSON.stringify({changes})],{type:'application/json'}))
  const link=document.createElement('a')
  link.href=url;link.download='studio-changes.json';link.click()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
 }
 const [error,warn]=useState('')
 function download(e){
  e.preventDefault()
  try{
   const stream=gitStream(files,run.staged,Object.fromEntries(new FormData(e.currentTarget)))
   const url=URL.createObjectURL(new Blob([stream],{type:'application/octet-stream'}))
   const link=document.createElement('a')
   link.href=url;link.download='studio.fi';link.click()
   setTimeout(()=>URL.revokeObjectURL(url),30000)
  }catch(err){warn(err.message)}
 }
 return <details><summary>Git · Export two commits</summary>
  <p>Includes eligible text sources and this change on a new review branch. Excludes binaries, original history and file modes. Review for secrets first.</p>
  <form onSubmit={download}>
   <input name="name" placeholder="Git author" required/>
   <input name="email" type="email" placeholder="Author email" required/>
   <input name="message" placeholder="Commit subject" required/>
   <button>Export Git history</button>
  </form>
  <pre>git init review{ '\n' }git -C review fast-import &lt; studio.fi{ '\n' }git -C review branch</pre>
  <small>Use Bash in a clean folder. Switch to the printed branch to inspect the commits.</small>
  {error&&<p role="alert">{error}</p>}
 </details>
}

export function AgentPanel(props){
 return props.workspace.session.mode==='Repair'?<RepairPanel {...props}/>:<DevelopmentPanel {...props}/>
}

function DevelopmentPanel({workspace,files,focus}){
 const {session,setSession,applyBatch}=workspace
 const {mode,run,goal=''}=session
 const [busy,wait]=useState(false),[error,fail]=useState('')
 const ctrl=useRef()
 const [review,reviewFirst]=useState(true),[auto,autoDeploy]=useState(false)
 const fresh=mode==='Build'&&!Object.values(files).some(Boolean)
 async function deploy(draft,signal){
  const source=Object.fromEntries(Object.entries({...files,...draft.staged}).filter(([p,v])=>eligible(p,v)))
  const req=await fetch('http://127.0.0.1:8801/preview',{method:'POST',signal,credentials:'omit',
   headers:{'Content-Type':'application/json','X-Studio-Client':'1'},body:JSON.stringify({...draft.release,files:source})})
  const data=await req.json()
  signal.throwIfAborted()
  if(req.status===422&&draft.blueprint)return {...draft,issue:data.error,verified:false,status:'running',release:null,
    events:[...draft.events,{actor:'deployment',tool:'preview',failed:true,result:data.error}]}
  if(!req.ok||!Number.isInteger(data.port)||data.port<8810||data.port>8819)throw Error(data.error||'Preview unavailable')
  const event={actor:'deployment',tool:'preview',result:'GET / and health returned 200 on port '+data.port}
  return remember({...draft,preview:{port:data.port,name:data.name},events:[...draft.events,event]},event)
 }
 async function previewNow(){
  const controller=new AbortController()
  ctrl.current=controller;wait(true);fail('')
  try{update({run:await deploy(run,controller.signal)})}
  catch(e){fail(e.message+' Check the local preview launcher.')}
  finally{wait(false)}
 }
 const [online,allow]=useState(false)
 const [delegate,assign]=useState('')
 useEffect(()=>()=>ctrl.current?.abort(),[files])
 const update=patch=>setSession(prev=>({...prev,...patch}))
 const build=mode==='Build'
 async function launch(resume){
  const controller=new AbortController()
  ctrl.current=controller;wait(true);fail('')
  try{
   let next=resume?{...run,status:'running',report:'',finishPending:goal.trim()?null:run.finishPending,verified:goal.trim()?false:run.verified,events:goal.trim()?[...run.events,{tool:'user',result:goal}]:run.events}:startRun(mode,goal,focus,session.plan)
   if(!resume)next={...next,depth:session.depth||"deep",contextLimit:session.contextLimit||23500,manuals:{...manuals,...session.overrides}}
   if(!resume&&session.memory)next={...next,...session.memory}
   if(delegate&&!next.active&&!next.blueprint)next=assignment(next,delegate,(goal||next.goal).slice(0,1500))
   if(!resume&&fresh&&!delegate)next={...next,planning:true,stack:session.stack||"python",reviewPlan:review}
   if(resume&&run.status==='question'&&run.blueprint&&goal.trim()){
    next={...next,planning:true,blueprint:null,reviewPlan:true,plan:[run.plan,run.blueprint.contract,'User decisions: '+goal].filter(Boolean).join('\n')}
   }
   if(resume&&run.status==='paused'&&goal.trim())next={...next,goal:(run.specification||run.goal)+'\n'+goal,specification:null,digests:[]}
   if(resume&&run.status==='review'&&goal.trim())next={...next,blueprint:null,preview:null,release:null}
   assign('')
   update({goal:'',run:next})
   const options={
    signal:controller.signal,budget:32,
    lookup:online?(body,signal)=>api('reference','POST',body,signal):undefined,
    model:(body,signal)=>api('assistant','POST',body,signal),
    execute:(body,signal)=>api('python-studio','POST',body,signal),
    save:async state=>{controller.signal.throwIfAborted();update({run:state})}
   }
   for(let attempt=0;attempt<=2;attempt++){
    const draft=await work(next,files,options)
    if(!auto||draft.reviewRisk||!draft.release||!draft.verified||draft.status!=='review')break
    next=await deploy(draft,controller.signal)
    update({run:next})
    if(next.preview)break
    if(attempt===2)throw Error('Preview failed after two repairs. Review deployment output.')
   }
  }catch(e){fail(controller.signal.aborted?'Stopped at the last checkpoint.':e.message)}
  finally{wait(false)}
 }
 const changed=Object.keys(run?.staged||{})
 const ready=run?.status==='review'
 const recent=run?.events.at(-1)
 const suite=run?.events.findLast(e=>e.tool==='pytest')
 return <div className="agentDesk">
  <div className="askScene"><Landscape/><h2>{build?'Build':'Plan'} <em>with Studio</em></h2>
   <p>{build?'Isolated draft · Python and Node checks':'Read-only · Architecture and trade-offs'}</p></div>
  <div className="agentBody">
   <AgentArtifacts run={run} files={files} overrides={session.overrides} change={overrides=>update({overrides})}/>
   {!run&&<p>{build?'Describe the outcome and acceptance criteria. Build can send source excerpts and test output to your model, write draft files and run Python and Node tests automatically. Use trusted code only.':'Start with your idea. The architect can explore source and consult specialists. No edits or execution.'}</p>}
   {!run&&<><label>Context <select value={session.depth||'deep'} onChange={e=>update({depth:e.target.value})}>
    <option value="deep">Deep · dependencies and source review</option>
    <option value="compact">Compact · limited excerpts</option>
   </select></label>
   <small>{goal.length.toLocaleString()} / 160,000 brief characters · {(session.contextLimit||23500).toLocaleString()} characters per request. {session.outputLimit?session.outputLimit.toLocaleString()+" output tokens requested.":"Output length is controlled by the provider."} Long briefs use section summaries. Deep builds review generated files after tests and use more calls.</small></>}
   {session.plan&&<details><summary>Selected plan</summary><pre>{session.plan}</pre></details>}
   {run&&<>
    <div className="agentProgress">
    <p role="status">{run.active||'supervisor'} · {busy?'Working…':ready?'Review':run.status==='question'?'Needs input':'Paused'} · {run.calls} calls · {run.chars.toLocaleString()} prompt chars</p>
    {recent&&<small>Latest {recent.actor||'user'} / {recent.tool} {recent.path} {recent.failed?' / check failed':''}</small>}
    {suite&&<small>{run.verified?'Current':'Last'} tests / {suite.result.split('\n').filter(Boolean).at(-1)?.slice(0,100)}</small>}
    </div>
    {run.bestSuite&&!busy&&!run.verified&&run.bestSuite.revision!==run.revision&&<details>
     <summary>Best test result / {run.bestSuite.passed} passed at revision {run.bestSuite.revision}</summary>
     <p>Restore the earlier source for review. Studio will rerun verification before release.</p>
     <button onClick={()=>update({run:{...run,staged:run.bestSuite.staged,revision:run.revision+1,results:null,verified:false,finishPending:null,release:null,preview:null,active:null,target:null,issue:'',status:'paused',events:[...run.events,{tool:'restore',result:'Restored r'+run.bestSuite.revision}]}})}>Restore best revision</button>
    </details>}
    {!busy&&run.checkpoints?.length>1&&<details><summary>Tested revisions · {run.checkpoints.length}</summary>
     <small>Restore a draft for inspection. Verification and deployment must run again.</small>
     {run.checkpoints.map(c=><button key={c.revision} disabled={c.revision===run.revision} onClick={()=>update({run:{...run,staged:c.staged,revision:run.revision+1,results:null,verified:false,finishPending:null,release:null,preview:null,active:null,target:null,issue:'',report:'',status:'paused',events:[...run.events,{tool:'restore',result:'Restored r'+c.revision}]}})}>Restore r{c.revision} · {c.passed} passed</button>)}
    </details>}
    <details><summary>Project goal</summary><strong>{run.specification||run.goal}</strong></details>
    <small>{run.model} {run.metered>0&&(' · '+run.tokens.toLocaleString()+' input tokens reported across '+run.metered+' calls')}</small>
    {run.usage?.length>0&&<details><summary>Prompt usage by call</summary>
     {run.usage.map(u=><small key={u.call} style={{display:'block'}}>#{u.call} / {u.actor} {u.path} / {u.chars.toLocaleString()} chars {u.tokens!=null?' / '+u.tokens+' input tokens':''}{u.context?.length>0&&' · '+u.context.map(c=>c.path+(c.partial?' (excerpt)':'')).join(', ')}</small>)}
     <p>Includes instructions, selected context and tool results. Characters are not tokens.</p>
    </details>}
    {run.counts&&<small>Last context · {run.counts.graphChars.toLocaleString()} graph characters · {run.counts.sourceChars.toLocaleString()} source characters indexed</small>}
    {run.reviewRisk&&<details open><summary>Unresolved contract concern</summary><pre>{run.reviewRisk}</pre></details>}
    {run.digests?.length>0&&<details><summary>Requirements · {run.digests.length} sections read</summary>
     {run.digests.map((d,i)=><p key={i}>{i+1}. {d}</p>)}
    </details>}
    {run.depth==='deep'&&build&&<details><summary>Independent review · {run.reviewedRevision===run.revision?'complete for this revision':'pending'}</summary>
     <small>Another pass by the configured model. Review findings still need verification.</small>
     {run.events.filter(e=>['source audit','contract review'].includes(e.tool)).map((e,i)=><div key={i}><strong>{e.path||'Contract'} · {e.failed?'Finding':'Checked'}</strong><pre>{e.result}</pre></div>)}
    </details>}
    {run.blueprint&&<div className="filePlan">
     {run.blueprint.journeys?.length>0&&<details open={run.status==='question'||ready}><summary>Acceptance checks / {run.results?.filter(t=>t.status==='passed').length||0} of {run.blueprint.journeys.length} passed</summary>
      {(run.results||run.blueprint.journeys).map(j=><p key={j.test}><b>{j.status||'Planned'}</b> {j.outcome}<br/><small>{j.test}</small></p>)}
     </details>}
     <strong>File plan</strong>
     {run.blueprint.files.map(f=><details key={f.path} open={run.status==='question'}><summary>{run.staged[f.path]?'Written':run.target===f.path?'Working':'Planned'} / {f.path} / {f.owner}</summary>
     <p>{f.purpose}</p>{!!f.needs.length&&<small>Uses {f.needs.join(', ')}</small>}</details>)}
     {run.status==='question'&&<><p>{run.blueprint.contract}</p>
      {run.blueprint.questions.map(q=><p key={q}>{q}</p>)}
      {!!run.blueprint.ideas.length&&<strong>Optional improvements</strong>}{run.blueprint.ideas.map(q=><label key={q}><input type="checkbox" checked={goal.split('\n').includes(q)} onChange={e=>update({goal:(e.target.checked?[goal,q]:goal.split('\n').filter(l=>l!==q)).filter(Boolean).join('\n')})}/> {q}</label>)}
      <small>Enter decisions below or build with the suggested defaults. Optional features require your approval.</small></>}
    </div>}
    {!!Object.keys(run.agents||{}).length&&<details><summary>Specialist memory</summary>
     {Object.entries(run.agents).map(([key,a])=><details key={key}><summary>{key} · {a.status} · {a.calls} calls</summary>
      <p>{a.goal}</p><small>{team[key].tools.join(' · ')}</small>
      {a.notes.map((n,i)=><pre key={i}>Revision {n.revision} · {n.text}</pre>)}
      {a.reports.map((n,i)=><pre key={i}>{n.goal}{'\n'}{n.report}</pre>)}
     </details>)}
    </details>}
    {run.events.map((e,i)=><details key={i} open={i===run.events.length-1&&!ready} className={e.failed?'issue':''}>
     <summary>{e.actor&&e.actor+' · '}{e.tool} {e.path} {e.failed?' · check failed':''}</summary><pre>{e.result}</pre>
    </details>)}
    {run.report&&<><small>Model summary · verify against the tool log</small><pre>{run.report}</pre></>}
    {run.preview?<p><a href={'http://127.0.0.1:'+run.preview.port+'/'} target="_blank" rel="noreferrer">Open local preview</a> / {run.preview.name} / health and home passed at launch</p>:run.release&&<p>Local preview pending.</p>}
    {changed.map(p=><details key={p}><summary>Diff · {p}</summary><pre>{createPatch(p,files[p]||'',run.staged[p])}</pre></details>)}
    {build&&<p>{run.verified?'Tests passed for this draft. Review coverage and deployment requirements.':'No current passing test run.'}</p>}
    {ready&&!build&&<button className="primary" onClick={()=>update({mode:'Build',memory:persistentMemory(run),plan:run.report,goal:run.specification||run.goal,run:null})}>Use plan in Build</button>}
    {ready&&build&&run.verified&&<>
     {run.release&&!run.preview&&!busy&&<button onClick={previewNow}>Deploy locally</button>}
     {run.release&&<details><summary>Local release · {run.release.replicas} workers</summary>
      <p>Review all source files first. Includes eligible project text and code. Uses Docker on loopback with a dedicated SQLite volume.</p>
      <button onClick={()=>releaseBundle(files,run)}>Export staging bundle</button>
      <pre>python tools/stage.py studio-release.json --name studio-review</pre>
     </details>}
     <ExportHistory run={run} files={files}/>
     <button className="primary" onClick={()=>applyBatch(run.staged)}>Apply {changed.length} files to draft</button>
    </>}
   </>}
   {error&&<p role="alert">{error}</p>}
   {!busy&&fresh&&!run&&!delegate&&<label>Build runtime <select value={session.stack||'python'} onChange={e=>update({stack:e.target.value})}>
    <option value="python">Python · pytest</option><option value="javascript">Node 22 · JavaScript</option><option value="typescript">Node 22 · TypeScript</option>
   </select></label>}
   {!busy&&fresh&&!run&&<label><input type="checkbox" checked={review} onChange={e=>reviewFirst(e.target.checked)}/> Review file plan and feature choices first</label>}
   {!busy&&build&&!ready&&(!fresh||!session.stack||session.stack==="python")&&<><label><input type="checkbox" checked={auto} onChange={e=>autoDeploy(e.target.checked)}/> Deploy locally after checks</label>
    {auto&&<small>Trusted code only. Sends eligible project files to the local Docker launcher on port 8801. Starts a persistent loopback preview for WSGI web apps.</small>}</>}
   {!busy&&<details><summary>Team &amp; permissions</summary>
    {!run?.active&&!run?.blueprint&&<select aria-label="Assign specialist" value={delegate} onChange={e=>assign(e.target.value)}>
      <option value="">Supervisor chooses</option>
      {Object.keys(team).map(k=><option key={k} value={k}>{k}</option>)}
    </select>}
    {delegate&&<p>{team[delegate].mission}</p>}
    <label><input type="checkbox" checked={online} onChange={e=>allow(e.target.checked)}/> Allow public documentation requests</label>
    <p>Only approved documentation hosts receive requested URL paths. Page excerpts go to your model. Leave off for private work.</p>
    <button onClick={()=>update({memory:null,run:run?{...run,briefs:[],agents:{},active:null}:null})}>Clear specialist notes</button>
   </details>}
   {!busy&&<textarea aria-label="Project goal" value={goal} maxLength={run?2500:160000} placeholder={run?'Add guidance or answer a question…':'What should the application do?'} onChange={e=>update({goal:e.target.value})}/>}
   <div className="agentActions">
    {busy?<button onClick={()=>ctrl.current.abort()}>Stop</button>:<>
     {run&&<button onClick={()=>{if(confirm('Discard this agent checkpoint and its proposed changes?')){fail('');update({goal:run.specification||run.goal,run:null,plan:'',memory:persistentMemory(run)})}}}>Reset</button>}
     <button className="primary" disabled={!run&&!goal.trim()||ready&&!goal.trim()} onClick={()=>launch(!!run)}>{run?.blueprint&&run.status==='question'?(goal.trim()?'Update file plan':'Approve & build'):run?'Continue':build?'Build & test':'Create plan'}</button>
    </>}
   </div>
   <small>Browser snapshots include checkpoints. Folder saves keep code and graph only.</small>
  </div>
 </div>
}
