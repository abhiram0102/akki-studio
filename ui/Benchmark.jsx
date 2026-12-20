import React,{useEffect,useState,useRef} from 'react'
import {streamRun} from './harnessStream.mjs'
import {usage,paired} from './benchmarkStats.mjs'
import {api} from './api.mjs'

export default function Benchmark(){
 const [rows,set]=useState([]),[enabled,enable]=useState(false),[message,status]=useState(''),[busy,wait]=useState(false)
 const abort=useRef()
 const [watching,watch]=useState(false)
 useEffect(()=>{
  if(busy)return
  let disposed=false,timer
  async function sync(){
   try{
    const r=await api('benchmark','GET')
    if(disposed)return
    enable(r.available);set(r.rows);watch(r.running)
    const p=r.progress
    if(r.running)status(p.completed+'/'+p.total+' · '+p.arm+' · '+p.label)
    else if(p?.total)status((r.rows.length===p.total?'Finished ':'Stopped after ')+r.rows.length+' trials')
    timer=setTimeout(sync,r.running?2500:15000)
   }catch{if(!disposed)timer=setTimeout(sync,5000)}
  }
  sync()
  return ()=>{disposed=true;clearTimeout(timer)}
 },[busy])
 if(!enabled&&!rows.length)return null
 async function start(){
  wait(true);set([])
  abort.current=new AbortController()
  try{
   await streamRun('benchmark',{},abort.current.signal,(kind,d)=>{
    if(kind==='row')set(old=>[...old,d])
    else status(kind==='done'?'Finished '+d.total+' trials':(d.arm||'Baseline')+' · '+d.label)
   })
  }catch(e){status(e.message)}finally{wait(false)}
 }
 const comparison=paired(rows)
 const percent=value=>value==null?'unavailable':Math.abs(value).toFixed(1)+'% '+(value<0?'less':value>0?'more':'change')
 return <details open><summary>AKKI regression benchmark</summary>
  <p>Single agent vs graph specialists. Each trial gets one patch. Runs send selected AKKI source to the configured model and replace the previous local report.</p>
  {busy?<button onClick={()=>abort.current.abort()}>Stop evaluation</button>:watching?<strong>Live evaluation</strong>:enabled&&<button onClick={start}>Run A/B benchmark</button>}
  <p role="status">{message}</p>
  {comparison.count>0&&<p>Team vs single · {comparison.count} paired cases<br/>Input usage {percent(comparison.input)} · Total usage {percent(comparison.total)}</p>}
  <small>Only team patches undergo critic review. Totals include the critic.</small>
  {['single','team'].map(arm=>{
   const data=rows.filter(r=>r.arm===arm)
   const stats=usage(data)
   return <details key={arm}><summary>{arm} · {data.filter(r=>r.passed).length}/{data.length} passed · {data.filter(r=>r.accepted).length} accepted</summary>
    <p>{stats.calls} calls · {stats.input??'—'} input tokens · {stats.output??'—'} output tokens · {stats.total??'—'} total</p>
    {[...new Set(data.map(r=>r.module).filter(Boolean))].map(m=>{
     const trials=data.filter(r=>r.module===m)
     return <p key={m}>{m.split('/').pop()} · {trials.filter(r=>r.passed).length}/{trials.length} passed</p>
    })}
    {data.map(r=><details key={r.case}><summary>{r.passed?'Pass':r.error?'Error':'Fail'} · {r.case}</summary><pre>{JSON.stringify(r,null,2)}</pre></details>)}
   </details>
  })}
  {!!rows.length&&<a download="benchmark.json" href={'data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(rows,null,2))}>Download results</a>}
 </details>
}