import React,{useMemo,useState} from 'react'
import {customize,documents,manuals,library} from './artifacts.mjs'
import {pack} from './repository.mjs'

export default function AgentArtifacts({run,files,overrides,change}){
 const [selected,select]=useState('')
 const [draft,edit]=useState(null)
 const [error,fail]=useState('')
 const [open,toggle]=useState(false)
 const docs=useMemo(()=>{
  if(!open)return {}
  const source=run?.manuals||{...manuals,...overrides}
  const policies=Object.fromEntries(Object.entries(source).map(([name,body])=>['instructions/'+name+'.md',body]))
  const guides=Object.fromEntries(Object.entries(library).map(([name,body])=>['guides/'+name+'.md',body]))
  return {...(run?documents(run,files):{}),...policies,...guides}
 },[run,files,open,overrides])
 const path=Object.hasOwn(docs,selected)?selected:Object.keys(docs)[0]
 const role=path?.split('/').at(-1)?.replace(/\.md$/,'')
 function download(){
  const url=URL.createObjectURL(new Blob([pack(docs)],{type:'application/zip'}))
  const a=document.createElement('a')
  a.href=url;a.download='studio-artifacts-r'+(run?.revision||0)+'.zip';a.click()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
 }
 return <details onToggle={e=>toggle(e.currentTarget.open)}>
  <summary>Agent instructions &amp; artifacts</summary>
  {open&&<>
   <select aria-label="Artifact file" value={path} onChange={e=>{select(e.target.value);edit(null);fail('')}}>
    {Object.keys(docs).map(p=><option key={p}>{p}</option>)}
   </select>
   {draft===null||run?<pre style={{whiteSpace:'pre-wrap',maxHeight:'42vh'}}>{docs[path]}</pre>:<textarea aria-label="Role instructions" maxLength={3500} value={draft} onChange={e=>edit(e.target.value)}/>}
   {!run&&path?.startsWith('instructions/')&&<><p>Project instructions apply to future Plan and Build runs. Permissions are enforced by Studio.</p>
    {draft===null?<button onClick={()=>edit(docs[path])}>Edit instructions</button>:<>
     <button onClick={()=>{try{change(customize(role,draft,overrides));edit(null);fail('')}catch(e){fail(e.message)}}}>Save instructions</button>
     <button onClick={()=>{edit(null);fail('')}}>Cancel</button></>}
    {overrides?.[role]&&<button onClick={()=>{const next={...overrides};delete next[role];change(next);edit(null);fail('')}}>Restore default</button>}
    {error&&<p role="alert">{error}</p>}
   </>}
   <p>Local export includes project decisions, tool output and source diffs. Review before sharing.</p>
   <button onClick={download}>Export Markdown ZIP</button>
  </>}
 </details>
}
