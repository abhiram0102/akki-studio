import {RequestPath} from './RequestPath.jsx'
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

export function Requests({close,index:files,source,visit,inspect}){
 const [rows,update]=useState([]),[index,choose]=useState(0),[running,set]=useState(false)
 const [nodes,move]=useState([])
 const [origin,host]=useState('http://localhost'),[detail,expand]=useState(true),[error,warn]=useState('')
 const [paste,setPaste]=useState(null)
 const remote=React.useRef(null)
 const row=rows[index]
 function accept(data){
  if(!data||!['id','caller','method','page'].every(k=>typeof data[k]==='string')||
    !['handler','route','consumer','outputType'].every(k=>data[k]==null||typeof data[k]==='string')||
    !['status','elapsed','server','readMs'].every(k=>data[k]==null||Number.isFinite(data[k]))||
    data.report&&(!Array.isArray(data.report.events)||data.report.events.length>2000||
     data.report.events.some(e=>!e||!['file','name','kind','module','info'].every(k=>typeof e[k]==='string')||!Number.isFinite(e.ms)||!Number.isInteger(e.line))||
     !['elapsed','size','chunks'].every(k=>data.report[k]==null||Number.isFinite(data.report[k]))))return warn('Invalid request report')
  update(old=>[data,...old.filter(r=>r.id!==data.id)].slice(0,80))
  choose(0);warn('');setPaste(null)
 }
 function connect(){
  if(!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))return warn('Use a local HTTP origin without a trailing slash.')
  const win=window.open(origin+'/studio/recorder.html#'+location.origin,'_blank')
  remote.current={win,origin}
  warn(win?'':'Use the recorder in a separate tab and paste a report.')
 }
 useEffect(()=>{
  function receive(e){
   if(e.source&&e.source===remote.current?.win&&e.origin===remote.current.origin&&e.data?.type==='studio-request')accept(e.data.row)
  }
  addEventListener('message',receive)
  return ()=>removeEventListener('message',receive)
 },[])
 useEffect(()=>{
  const channel=new BroadcastChannel('akki-studio-requests-v1')
  channel.onmessage=({data})=>{
   if(!running||!data?.id||typeof data.method!=='string')return
   accept(data)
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
 <nav><input aria-label="Local app origin" value={origin} onChange={e=>host(e.target.value)}/><button onClick={connect}>Connect local app</button>
 <button onClick={()=>setPaste('')}>Import report</button>
 {row&&<button onClick={()=>expand(!detail)}>{detail?'Timing diagram':'Data flow'}</button>}</nav>
 {paste!==null&&<div className="reportImport"><textarea autoFocus aria-label="Recorder JSON" placeholder="Paste the selected request from the local recorder" value={paste} onChange={e=>setPaste(e.target.value)}/>
 <button disabled={!paste.trim()} onClick={()=>{try{accept(JSON.parse(paste))}catch{warn('Invalid JSON. Paste a complete recorder report.')}}}>Load request</button>
 <button onClick={()=>{setPaste(null);warn('')}}>Cancel</button></div>}
 <p>{error||'Start capture for this origin or connect an instrumented local app. Reports exclude payload values.'}</p>
 <section><article className="requestList">{rows.map((r,i)=><button key={r.id} className={index===i?'tab':''} onClick={()=>choose(i)}>{r.status} · {r.method} {r.route||'Unmatched'}</button>)}</article>
 <article>{row?<>{detail?<RequestPath key={row.id} row={row} files={source} index={files} visit={n=>{close();visit(n,false)}}/>:<div className="canvas"><Flow key={row.id} nodes={nodes} edges={nodes.slice(1).map((n,i)=>({id:n.id,source:String(i),target:n.id,animated:true,markerEnd:{type:MarkerType.ArrowClosed}}))} onNodesChange={c=>move(prev=>applyNodeChanges(c,prev))} fitView nodesConnectable={false}><Background/><Controls/></Flow></div>
}
 <footer>{row.handler} · {row.id}</footer></>:<p>{running?'Waiting for an API request…':'Start capture, then open the app.'}</p>}</article></section>
 </div></div>
}
