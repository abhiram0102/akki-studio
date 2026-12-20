import React,{useState} from 'react'
import {api} from './api.mjs'

export default function ProjectMemory({workspace}){
 const {space,session,setSession}=workspace
 const [data,set]=useState(),[error,fail]=useState(''),[note,edit]=useState(''),[busy,wait]=useState(false)
 async function sync(method='GET'){
  if(method==='DELETE'&&!confirm('Clear shared agent memory for this workspace? Saved drafts, chat and run checkpoints remain.'))return
  wait(true);fail('')
  try{
   const result=await api('memory/'+space,method,method==='POST'?{text:note.trim()}:undefined)
   set(result)
   if(method==='POST')edit('')
   if(method==='DELETE')setSession(s=>({...s,recalled:[]}))
  }catch(e){fail(String(e.message))}finally{wait(false)}
 }
 return <details className="projectMemory" onToggle={e=>{if(e.currentTarget.open)sync()}}>
  <summary>Project memory · {session.recalled?.length||0} recalled</summary>
  <p>Local SQLite stores file hashes, links and short evidence summaries. Relevant notes and code snippets may reach your configured model. Keep secrets out.</p>
  <p>Reopen a browser snapshot or the same linked directory to continue. New ZIP imports start fresh.</p>
  {data&&<small>{data.files} files · {data.links} links · {data.facts} records</small>}
  {!!session.recalled?.length&&<details><summary>Last retrieval</summary>
   {session.recalled.map(item=><p key={item.id}>{item.kind} · {item.hops} hops · {item.summary}</p>)}
  </details>}
  <textarea aria-label="Project decision" maxLength={480} value={note} onChange={e=>edit(e.target.value)} placeholder="Record a project decision…"/>
  <button disabled={busy||!note.trim()} onClick={()=>sync('POST')}>Remember decision</button>
  <button disabled={busy} onClick={()=>sync()}>Refresh</button>
  {error&&<p role="alert">{error}</p>}
  {data?.items.map(item=><details key={item.id}>
   <summary>{item.kind} · {item.id.slice(0,8)} · {new Date(item.at).toLocaleString()}</summary>
   <p>{item.summary}</p><small>{item.paths.join(', ')||'Project-wide'} · {item.run}</small>
  </details>)}
  <button disabled={busy} onClick={()=>sync('DELETE')}>Clear project memory</button>
 </details>
}
