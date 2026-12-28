import {extend,listChats,saveChat} from './journey.mjs'
import RepairPanel from './RepairPanel.jsx'
import AgentArtifacts from './AgentArtifacts.jsx'
import {manuals} from './artifacts.mjs'
import React,{useEffect,useRef,useState} from 'react'
import {fingerprint,project,streamRun} from './harnessStream.mjs'
import {api} from './api.mjs'
import {releaseSpec} from './team.mjs'
import {eligible} from './eligible.mjs'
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
  <button onClick={exportChanges}>Export changes for Git</button>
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

export function Timeline({events=[]}){
 if(!events.length)return <p>Run Ask, Plan or Build to inspect the agents.</p>
 return <section aria-label="Agent timeline">{events.map((e,i)=><details key={i}>
  <summary>{e.agent} · {e.ended?((e.ended-e.started).toFixed(2)+' s'):'started'} {e.calls?.map(c=>c.tokens==null?c.chars+' chars':c.tokens+' tokens').join(' ')}</summary>
  <p>{e.goal}</p><small>{new Date(e.started*1000).toLocaleTimeString()} → {e.ended?new Date(e.ended*1000).toLocaleTimeString():'…'}</small>
  {!!Object.keys(e.args||{}).length&&<pre>{JSON.stringify(e.args,null,2)}</pre>}{e.revisions?.map((r,j)=><p key={j}>{r}</p>)}<small>{e.tools.join(' · ')}</small>
  {e.calls?.map((c,j)=><p key={j}>{c.model} · {c.output_chars} output chars · {c.memory_chars||0} memory chars</p>)}
  <pre>{JSON.stringify(e.artifact,null,2)}</pre>
 </details>)}</section>
}

function DevelopmentPanel({workspace,files,index,graph,symbol}){
 const {session,setSession,applyBatch}=workspace
 const {mode,goal='',stack='python',turns=[],events=[],result}=session
 const [busy,wait]=useState(false),[error,fail]=useState(''),[reply,answer]=useState('')
 const ctrl=useRef(),latest=useRef(files)
 latest.current=files
 useEffect(()=>()=>ctrl.current?.abort(),[files])
 const update=data=>setSession(s=>({...s,...data}))
 const pending=result?.pending
 const build=mode==='Build'
 async function launch(response){
  wait(true);fail('')
  const abort=new AbortController()
  ctrl.current=abort
  try{
   const hash=await fingerprint(files,'')
   const projectData=project(files,index,graph,symbol,null)
   const {files:source,...selection}=projectData
   const input=response?session.input:{...selection,memory_id:workspace.space,mode,stack,repo_id:symbol.path.slice(-200),task_prompt:goal,
    profiles:{...manuals,...session.overrides},history:turns.slice(-3).map(t=>t.question+'\n'+t.answer).join('\n').slice(-3000)}
   if(response&&session.hash!==hash)throw Error('Workspace changed. Start a new request.')
   const job={...input,files:source}
   if(!response)update({input,hash,events:[],result:null,run:null})
   await streamRun(response?'team/'+result.run_id+'/resume':'team/stream',response?{job,answer:response,checkpoint:result.checkpoint}:job,abort.signal,(kind,d)=>{
    if(kind==='run')update({thread:d.run_id,recalled:d.recalled})
    if(kind==='agent_start')setSession(s=>({...s,events:[...(s.events||[]),d]}))
    if(kind==='revision')setSession(s=>({...s,events:s.events.map(e=>!e.ended&&e.agent===d.agent?{...e,revisions:[...(e.revisions||[]),d.reason]}:e)}))
    if(kind==='handoff')setSession(s=>({...s,events:s.events.map(e=>e.started===d.started&&e.agent===d.agent?{...e,...d}:e)}))
    if(kind==='done'||kind==='approval_required'){
     answer('')
     if(d.changes){
      if(latest.current!==files||Object.keys(d.changes).some(p=>Object.hasOwn(files,p)&&!Object.hasOwn(source,p)))throw Error('Source changed or file protected.')
      update({result:d,run:{stack:input.stack,staged:d.changes}})
     }else update({result:d})
     if(kind==='done'&&d.answer){
      const turn={question:goal,answer:d.answer,view:symbol.path}
      let chatId=session.chatId
      if(mode==='Ask')try{
       const old=listChats(localStorage).find(r=>r.id===chatId&&r.scope===workspace.space)
       const next=extend(old,turn,workspace.space,workspace.label||symbol.path)
       saveChat(localStorage,next);chatId=next.id
      }catch{fail('Chat could not be saved in this browser.')}
      update({chatId,turns:[...turns,turn].slice(-20),goal:''})
     }
    }
   })
  }catch(e){fail(abort.signal.aborted?'Stopped. No files applied.':e.message)}
  finally{wait(false)}
 }
 async function clear(){
  try{
   if(session.thread)await api('assistant/'+session.thread,'DELETE')
   update({thread:null,result:null,events:[],run:null,input:null});fail('');answer('')
  }catch(e){fail(e.message)}
 }
 const active=result&&session.input?.mode===mode
 const staged=active&&session.run?.staged
 async function apply(){
  if(await fingerprint(files,'')!==session.hash||latest.current!==files)return fail('Workspace changed since review.')
  applyBatch(staged);update({run:null,result:null})
 }
 async function preview(form,download){
  try{
   const data=new FormData(form)
   const release=releaseSpec(data.get('entry'),JSON.stringify({health:data.get('health'),replicas:Number(data.get('replicas'))}),{...files,...staged})
   if(download)return releaseBundle(files,{staged,release})
   const source=Object.fromEntries(Object.entries({...files,...staged}).filter(([p,v])=>eligible(p,v)))
   const res=await fetch('http://127.0.0.1:8801/preview',{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json','X-Studio-Client':'1'},body:JSON.stringify({...release,files:source})})
   const body=await res.json()
   if(!res.ok||!Number.isInteger(body.port)||body.port<8810||body.port>8819)throw Error(body.error||'Preview unavailable')
   update({preview:body.port})
  }catch(e){fail(e.message)}
 }
 return <div className="agentDesk">
  <div className="askScene"><Landscape/><h2>{mode} <em>with Studio</em></h2><p>{symbol.qual} · {build?'Sandbox and review':'Read only'}</p></div>
  <div className="agentBody">
   {!pending&&!busy&&<>
    <textarea aria-label="Request" maxLength={160000} value={goal} placeholder={mode==='Ask'?'Ask about the selected code…':'Describe the outcome and constraints…'} onChange={e=>update({goal:e.target.value})}/>
    {mode!=='Ask'&&<label>Runtime <select value={stack} onChange={e=>update({stack:e.target.value})}>{['python','javascript','typescript'].map(x=><option key={x}>{x}</option>)}</select></label>}
    <button className="primary" disabled={!goal.trim()} onClick={()=>launch()}>{mode==='Ask'?'Ask AI':'Start '+mode}</button>
    <details><summary>Context and agent instructions</summary>
     <p>Eligible text goes to the local API. The provider receives selected excerpts, questions and recent answers. Local SQLite checkpoints include excerpts and drafts. Build runs trusted code in the test worker.</p>
     <AgentArtifacts files={files} overrides={session.overrides} change={overrides=>update({overrides})}/>
    </details>
   </>}
   {busy&&<button onClick={()=>ctrl.current.abort()}>Stop</button>}
   {error&&<p role="alert">{error}</p>}
   {result&&!active&&<button onClick={()=>update({mode:session.input.mode})}>Return to {session.input.mode} result</button>}
   {active&&!busy&&<>
    <p role="status">{pending?'Waiting for review':result.status} · {result.usage.length} model calls · {result.usage.reduce((n,c)=>n+c.chars,0).toLocaleString()} input chars</p>
    <Evidence result={result}/>
    {result.answer&&<a href={'?evidence='+result.run_id} target="_blank" rel="noreferrer">Open local evidence report</a>}
    <details><summary>Task brief</summary><pre>{JSON.stringify(result.brief,null,2)}</pre></details>
    {result.answer&&<pre className="aiAnswer">{result.answer}</pre>}
    {result.plan&&<><p>{result.plan.approach}</p>{result.plan.files.map(f=><details key={f.path}><summary>{f.path} · {f.owner}</summary><p>{f.purpose}</p><small>{f.needs.join(', ')}</small></details>)}
     <p>{result.plan.checks.join(' · ')}</p><p>{result.plan.risks.join(' · ')}</p>
     {mode==='Plan'&&<button onClick={()=>update({mode:'Build',goal:(session.input.task_prompt+'\nRequested plan:\n'+JSON.stringify(result.plan)).slice(0,160000),result:null})}>Use plan in Build</button>}</>}
    {result.verification&&<details open><summary>{result.verification.passed?'Checks passed':'Verification failed'} · {result.attempts} repairs</summary><pre>{JSON.stringify(result.verification,null,2)}</pre><p>{result.verdict?.critique}</p></details>}
    {pending&&!busy&&<>
     {pending.kind==='questions'&&(pending.questions||result.brief.questions).map((q,i)=><p key={i}>{q}</p>)}
     {pending.diff?<pre>{pending.diff}</pre>:<textarea aria-label="Reply" maxLength={4000} value={reply} placeholder={pending.kind==='plan'?'Request a revision…':'Answer the questions…'} onChange={e=>answer(e.target.value)}/>}
     {pending.kind!=='patch'&&<button disabled={!reply.trim()} onClick={()=>launch(pending.kind==="plan"?"Revision: "+reply:reply)}>Send reply</button>}
     {pending.kind!=='questions'&&<button disabled={!!reply} className="primary" onClick={()=>launch('approve')}>{pending.kind==='plan'?'Approve plan and build':'Approve patch'}</button>}
    </>}
    {staged&&<>
     <button className="primary" onClick={apply}>Apply to draft</button>
     <ExportHistory files={files} run={session.run}/>
     {session.run.stack==='python'&&<details><summary>Local Python preview</summary>
      <form onSubmit={e=>{e.preventDefault();preview(e.currentTarget,false)}}>
       <input name="entry" required placeholder="module:callable"/><input name="health" defaultValue="/health"/><input name="replicas" type="number" min="1" max="4" defaultValue="1"/>
       <button>Deploy locally</button><button type="button" onClick={e=>preview(e.target.form,true)}>Download release</button>
      </form>{session.preview&&<a href={'http://127.0.0.1:'+session.preview}>Open preview</a>}</details>}
    </>}
   </>}
   {!!events.length&&<details open><summary>Agents · {events.length}</summary><Timeline events={events}/></details>}
   {!!turns.length&&<details><summary>Recent questions · {turns.length}</summary>{turns.map((t,i)=><div key={i}><b>{t.question}</b><pre>{t.answer}</pre></div>)}<button onClick={()=>update({turns:[],chatId:null})}>Start fresh</button></details>}
   {!busy&&session.thread&&<button onClick={clear}>Discard run and delete checkpoints</button>}
  </div>
 </div>
}

function Evidence({result}){
 return <>
    {result.usage.length>0&&result.usage.every(c=>Number.isInteger(c.tokens)&&Number.isInteger(c.completion_tokens))&&
     <small>{result.usage.reduce((n,c)=>n+c.tokens,0).toLocaleString()} input tokens · {result.usage.reduce((n,c)=>n+c.completion_tokens,0).toLocaleString()} output tokens</small>}
    {!!result.sources?.length&&<details open><summary>Source evidence · {result.sources.length} ranges</summary>
     {result.sources.map(s=><p key={s.path+':'+s.start}><code>{s.path}:{s.start}–{s.end}</code> {s.symbol} · {s.reason}{s.partial?' · partial':''} · <small title={s.sha256}>{s.sha256.slice(0,10)}</small></p>)}
     <small>Static source at request time. Call candidates are unverified.</small></details>}
 </>
}

export function EvidenceReport({id}){
 const [result,setResult]=useState(null),[error,setError]=useState('')
 useEffect(()=>{
  if(!/^[a-f0-9-]{36}$/i.test(id)){setError('Invalid run identifier.');return}
  api('team/'+id+'/evidence','GET').then(setResult).catch(e=>setError(e.message))
 },[id])
 return <div className="repairReport"><main>
  <a href="./">← Studio</a>
  <h1>Ask AI · Evidence report</h1>
  {error?<p role="alert">{error}</p>:!result?<p>Loading checkpoint…</p>:<>
   <p>{result.usage.at(-1)?.model} · {result.status}</p>
   <pre>{result.answer}</pre>
   <Evidence result={result}/>
   {result.usage.map((c,i)=><p key={i}>{c.agent} · {c.tokens??'—'} input · {c.completion_tokens??'—'} output</p>)}
  </>}
 </main></div>
}
