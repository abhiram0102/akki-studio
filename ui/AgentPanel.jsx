import React,{useEffect,useRef,useState} from 'react'
import {createPatch} from 'diff'
import {api} from './api.mjs'
import {startRun,work} from './harness.mjs'
import {gitStream} from './gitStream.mjs'
import Landscape from './Landscape.jsx'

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
 useEffect(()=>()=>ctrl.current?.abort(),[files])
 const update=patch=>setSession(prev=>({...prev,...patch}))
 const build=mode==='Build'
 async function launch(resume){
  const controller=new AbortController()
  ctrl.current=controller;wait(true);fail('')
  try{
   const next=resume?{...run,status:'running',report:'',verified:goal.trim()?false:run.verified,events:goal.trim()?[...run.events,{tool:'user',result:goal}]:run.events}:startRun(mode,goal,focus,session.plan)
   update({goal:'',run:next})
   await work(next,files,{
    signal:controller.signal,
    model:(body,signal)=>api('assistant','POST',body,signal),
    execute:(body,signal)=>api('python-studio','POST',body,signal),
    save:async state=>{controller.signal.throwIfAborted();update({run:state})}
   })
  }catch(e){fail(controller.signal.aborted?'Stopped at the last checkpoint.':e.message)}
  finally{wait(false)}
 }
 const changed=Object.keys(run?.staged||{})
 const ready=run?.status==='review'
 return <div className="agentDesk">
  <div className="askScene"><Landscape/><h2>{build?'Build':'Plan'} <em>with Studio</em></h2>
   <p>{build?'Isolated draft · Python checks':'Read-only · Architecture and trade-offs'}</p></div>
  <div className="agentBody">
   {!run&&<p>{build?'Describe the outcome and acceptance criteria. Build can send source excerpts and test output to your model, write draft files and run Python automatically. Use trusted code only.':'Start with your idea. The architect can explore source and consult specialists. No edits or execution.'}</p>}
   {session.plan&&<details><summary>Selected plan</summary><pre>{session.plan}</pre></details>}
   {run&&<>
    <strong>{run.goal}</strong>
    <p role="status">{busy?'Working…':ready?'Review':run.status==='question'?'Needs input':'Paused'} · {run.calls} calls · {run.chars.toLocaleString()} prompt chars</p>
    <small>{run.model} {run.metered>0&&(' · '+run.tokens.toLocaleString()+' input tokens reported across '+run.metered+' calls')}</small>
    {run.events.map((e,i)=><details key={i} open={i===run.events.length-1&&!ready} className={e.failed?'issue':''}>
     <summary>{e.tool} {e.path} {e.failed?' · check failed':''}</summary><pre>{e.result}</pre>
    </details>)}
    {run.report&&<pre>{run.report}</pre>}
    {changed.map(p=><details key={p}><summary>Diff · {p}</summary><pre>{createPatch(p,files[p]||'',run.staged[p])}</pre></details>)}
    {build&&<p>{run.verified?'Pytest passed for this draft. Review coverage and deployment requirements.':'No current passing test run.'}</p>}
    {ready&&!build&&<button className="primary" onClick={()=>update({mode:'Build',plan:run.report,goal:run.goal,run:null})}>Use plan in Build</button>}
    {ready&&build&&run.verified&&<>
     <ExportHistory run={run} files={files}/>
     <button className="primary" onClick={()=>applyBatch(run.staged)}>Apply {changed.length} files to draft</button>
    </>}
   </>}
   {error&&<p role="alert">{error}</p>}
   {!busy&&<textarea aria-label="Project goal" value={goal} maxLength={2500} placeholder={run?'Add guidance or answer a question…':'What should the application do?'} onChange={e=>update({goal:e.target.value})}/>}
   <div className="agentActions">
    {busy?<button onClick={()=>ctrl.current.abort()}>Stop</button>:<>
     {run&&<button onClick={()=>{if(confirm('Discard this agent checkpoint and its proposed changes?')){fail('');update({goal:run.goal,run:null,plan:''})}}}>Reset</button>}
     <button className="primary" disabled={!run&&!goal.trim()||ready&&!goal.trim()} onClick={()=>launch(!!run)}>{run?'Continue':build?'Build & test':'Create plan'}</button>
    </>}
   </div>
   <small>Save graph to keep this checkpoint in this browser.</small>
  </div>
 </div>
}
