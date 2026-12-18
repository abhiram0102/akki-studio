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

export function AgentPanel({workspace,files,focus}){
 const {session,setSession,applyBatch}=workspace
 const {mode,run,goal=''}=session
 const [busy,wait]=useState(false),[error,fail]=useState('')
 const ctrl=useRef()
 const [online,allow]=useState(false)
 const [delegate,assign]=useState('')
 useEffect(()=>()=>ctrl.current?.abort(),[files])
 const update=patch=>setSession(prev=>({...prev,...patch}))
 const build=mode==='Build'
 async function launch(resume){
  const controller=new AbortController()
  ctrl.current=controller;wait(true);fail('')
  try{
   let next=resume?{...run,status:'running',report:'',verified:goal.trim()?false:run.verified,events:goal.trim()?[...run.events,{tool:'user',result:goal}]:run.events}:startRun(mode,goal,focus,session.plan)
   if(!resume&&session.memory)next={...next,...session.memory}
   if(delegate&&!next.active)next=assignment(next,delegate,goal||next.goal)
   assign('')
   update({goal:'',run:next})
   await work(next,files,{
    signal:controller.signal,budget:32,
    lookup:online?(body,signal)=>api('reference','POST',body,signal):undefined,
    model:(body,signal)=>api('assistant','POST',body,signal),
    execute:(body,signal)=>api('python-studio','POST',body,signal),
    save:async state=>{controller.signal.throwIfAborted();update({run:state})}
   })
  }catch(e){fail(controller.signal.aborted?'Stopped at the last checkpoint.':e.message)}
  finally{wait(false)}
 }
 const changed=Object.keys(run?.staged||{})
 const ready=run?.status==='review'
 const recent=run?.events.at(-1)
 const suite=run?.events.findLast(e=>e.tool==='pytest')
 return <div className="agentDesk">
  <div className="askScene"><Landscape/><h2>{build?'Build':'Plan'} <em>with Studio</em></h2>
   <p>{build?'Isolated draft · Python checks':'Read-only · Architecture and trade-offs'}</p></div>
  <div className="agentBody">
   {!run&&<p>{build?'Describe the outcome and acceptance criteria. Build can send source excerpts and test output to your model, write draft files and run Python automatically. Use trusted code only.':'Start with your idea. The architect can explore source and consult specialists. No edits or execution.'}</p>}
   {session.plan&&<details><summary>Selected plan</summary><pre>{session.plan}</pre></details>}
   {run&&<>
    <div className="agentProgress">
    <p role="status">{run.active||'supervisor'} · {busy?'Working…':ready?'Review':run.status==='question'?'Needs input':'Paused'} · {run.calls} calls · {run.chars.toLocaleString()} prompt chars</p>
    {recent&&<small>Latest {recent.actor||'user'} / {recent.tool} {recent.path} {recent.failed?' / check failed':''}</small>}
    {suite&&<small>{run.verified?'Current':'Last'} pytest / {suite.result.split('\n').filter(Boolean).at(-1)?.slice(0,100)}</small>}
    </div>
    <details><summary>Project goal</summary><strong>{run.goal}</strong></details>
    <small>{run.model} {run.metered>0&&(' · '+run.tokens.toLocaleString()+' input tokens reported across '+run.metered+' calls')}</small>
    {run.counts&&<small>Last context · {run.counts.graphChars.toLocaleString()} graph characters · {run.counts.sourceChars.toLocaleString()} source characters indexed</small>}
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
    {run.release&&<p>Staging proposal only. Deployment has not been verified by this session.</p>}
    {changed.map(p=><details key={p}><summary>Diff · {p}</summary><pre>{createPatch(p,files[p]||'',run.staged[p])}</pre></details>)}
    {build&&<p>{run.verified?'Pytest passed for this draft. Review coverage and deployment requirements.':'No current passing test run.'}</p>}
    {ready&&!build&&<button className="primary" onClick={()=>update({mode:'Build',memory:persistentMemory(run),plan:run.report,goal:run.goal,run:null})}>Use plan in Build</button>}
    {ready&&build&&run.verified&&<>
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
   {!busy&&<details><summary>Team &amp; permissions</summary>
    {!run?.active&&<select aria-label="Assign specialist" value={delegate} onChange={e=>assign(e.target.value)}>
      <option value="">Supervisor chooses</option>
      {Object.keys(team).map(k=><option key={k} value={k}>{k}</option>)}
    </select>}
    {delegate&&<p>{team[delegate].mission}</p>}
    <label><input type="checkbox" checked={online} onChange={e=>allow(e.target.checked)}/> Allow public documentation requests</label>
    <p>Only approved documentation hosts receive requested URL paths. Page excerpts go to your model. Leave off for private work.</p>
    <button onClick={()=>update({memory:null,run:run?{...run,briefs:[],agents:{},active:null}:null})}>Clear specialist notes</button>
   </details>}
   {!busy&&<textarea aria-label="Project goal" value={goal} maxLength={2500} placeholder={run?'Add guidance or answer a question…':'What should the application do?'} onChange={e=>update({goal:e.target.value})}/>}
   <div className="agentActions">
    {busy?<button onClick={()=>ctrl.current.abort()}>Stop</button>:<>
     {run&&<button onClick={()=>{if(confirm('Discard this agent checkpoint and its proposed changes?')){fail('');update({goal:run.goal,run:null,plan:'',memory:persistentMemory(run)})}}}>Reset</button>}
     <button className="primary" disabled={!run&&!goal.trim()||ready&&!goal.trim()} onClick={()=>launch(!!run)}>{run?'Continue':build?'Build & test':'Create plan'}</button>
    </>}
   </div>
   <small>Save graph to keep this checkpoint in this browser.</small>
  </div>
 </div>
}
