import React,{useEffect,useState,useRef} from 'react'
import {streamRun} from './harnessStream.mjs'
import {api} from './api.mjs'

export default function Benchmark(){
 const [rows,set]=useState([]),[enabled,enable]=useState(false),[message,status]=useState(''),[busy,wait]=useState(false)
 const abort=useRef()
 useEffect(()=>{api('benchmark','GET').then(r=>{enable(r.available);set(r.rows)}).catch(()=>{})},[])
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
 return <details open><summary>AKKI regression benchmark</summary>
  <p>Single agent vs graph specialists. Each trial gets one patch. Runs send selected AKKI source to the configured model and replace the previous local report.</p>
  {busy?<button onClick={()=>abort.current.abort()}>Stop evaluation</button>:enabled&&<button onClick={start}>Run A/B benchmark</button>}
  <p role="status">{message}</p>
  {['single','team'].map(arm=>{
   const data=rows.filter(r=>r.arm===arm)
   const calls=data.flatMap(r=>r.calls)
   return <details key={arm}><summary>{arm} · {data.filter(r=>r.passed).length}/{data.length} passed · {data.filter(r=>r.accepted).length} accepted</summary>
    <p>{calls.length} calls · {calls.reduce((n,c)=>n+c.chars,0).toLocaleString()} input chars · {calls.length&&calls.every(c=>Number.isInteger(c.tokens))?calls.reduce((n,c)=>n+c.tokens,0)+' input tokens':'tokens unavailable'}</p>
    {data.map(r=><details key={r.case}><summary>{r.passed?'Pass':r.error?'Error':'Fail'} · {r.case}</summary><pre>{JSON.stringify(r,null,2)}</pre></details>)}
   </details>
  })}
  {!!rows.length&&<a download="benchmark.json" href={'data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(rows,null,2))}>Download results</a>}
 </details>
}