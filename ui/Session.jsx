import React,{useState,useEffect} from 'react'
import Flow,{Background,Controls,MarkerType} from 'reactflow'
import {applyNodeChanges} from 'reactflow'

import {dbAction} from './storage.mjs'
export function useShelf(){
 const [saved,list]=useState([]),[notice,say]=useState('')
 const refresh=()=>dbAction('readonly',s=>s.getAllKeys()).then(list).catch(e=>say(e.message))
 useEffect(()=>{refresh()},[])
 async function save(snapshot){
  try{
   const id=snapshot.label.trim()+' · '+new Date().toISOString()
   await dbAction('readwrite',s=>s.add({...snapshot,id}))
   await refresh()
   say('Saved in this browser')
   return id
  }catch(e){say('Save failed · '+e.message)}
 }
 async function read(id){
  const record=await dbAction('readonly',s=>s.get(id))
  if(!record)throw Error('Saved graph unavailable')
  return record
 }
 return {saved,notice,save,read,say}
}

export function Requests({close,index:files,visit,inspect}){
 const [rows,update]=useState([]),[index,choose]=useState(0),[running,set]=useState(false)
 const [nodes,move]=useState([])
 const row=rows[index]
 useEffect(()=>{
  const channel=new BroadcastChannel('akki-studio-requests-v1')
  channel.onmessage=({data})=>{
   if(!running||!data?.id||typeof data.method!=='string')return
   if(data.report){
    if(Array.isArray(data.report.events))update(old=>old.map(r=>r.id===data.id?data:r))
    return
   }
   update(old=>[data,...old].slice(0,80));choose(0)
  }
  const timer=setTimeout(()=>set(false),600000)
  if(running)localStorage.setItem('studio.traceUntil',String(Date.now()+600000))
  return()=>{clearTimeout(timer);channel.close();localStorage.removeItem('studio.traceUntil')}
 },[running])
 useEffect(()=>{
  if(!row)return
  const labels=[[row.page,row.caller],[row.method,row.route||'Uncorrelated request'],[row.handler||'No handler reported',row.server==null?'No server timing':row.server+' ms to headers'],['HTTP '+row.status,row.elapsed+' ms in browser']]
  move(labels.map(([label,info],i)=>({id:String(i),position:{x:45,y:i*100},data:{label:<div title={label+' · '+info}><strong>{label}</strong><small>{info}</small></div>},style:{width:330}})))
 },[row])
 return <div className="shade"><div className="requestPanel">
 <nav><b>App requests</b>{row&&inspect&&<button onClick={()=>inspect(row)}>Inspect in Repair</button>}<button className="primary" onClick={()=>set(!running)}>{running?'Stop capture':'Start capture'}</button>
 <a href="/" target="_blank" rel="noreferrer">Open app ↗</a><button onClick={close}>Close</button></nav>
 <p>Capture same-origin API timing and opt-in server types for ten minutes. Use the app in another tab. Bodies, query strings and credentials are excluded.</p>
 <section><article className="requestList">{rows.map((r,i)=><button key={r.id} className={index===i?'tab':''} onClick={()=>choose(i)}>{r.status} · {r.method} {r.route||'Unmatched'}</button>)}</article>
 <article>{row?<><div className="canvas"><Flow key={row.id} nodes={nodes} edges={nodes.slice(1).map((n,i)=>({id:n.id,source:String(i),target:n.id,animated:true,markerEnd:{type:MarkerType.ArrowClosed}}))} onNodesChange={c=>move(prev=>applyNodeChanges(c,prev))} fitView nodesConnectable={false}><Background/><Controls/></Flow></div>
 {row.report&&<div className="runtimeEvents">
 <strong>{row.report.done?row.report.complete?'Complete':'Interrupted':'Streaming'} · {row.report.size} bytes · {row.report.chunks} chunks · {row.report.elapsed??'…'} ms {row.report.limited?' · event limit reached':''}</strong>
 {row.report.events.map((ev,i)=>{
 const paths=Object.keys(files||{}).filter(p=>p===ev.file||p.endsWith('/'+ev.file))
 const exact=paths.filter(p=>('/'+p).endsWith('/'+ev.module?.replaceAll('.','/')+'.py'))
 const path=exact.length===1?exact[0]:paths.length===1?paths[0]:null
 return <button key={i} disabled={!path} onClick={()=>{
 const root=files[path]
 const find=n=>n.children.flatMap(c=>[c,...find(c)])
 const matches=find(root).filter(n=>n.kind==='function'&&n.name===ev.name)
 const target=matches.length===1?matches[0]:matches.filter(n=>n.line<=ev.line+1).sort((a,b)=>b.line-a.line)[0]
 close();visit(target||root,false)
 }}>{ev.ms} ms · {ev.kind} · {ev.file}:{ev.line} · {ev.name} {ev.info}</button>
 })}
 </div>}
 <footer>{row.handler} · {row.id}</footer></>:<p>{running?'Waiting for an API request…':'Start capture, then open the app.'}</p>}</article></section>
 </div></div>
}
