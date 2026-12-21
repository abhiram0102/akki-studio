import React,{useMemo,useState} from 'react'
import {api} from './api.mjs'
import {leads} from './relationReview.mjs'

export default function RelationReview({files,index,missing,inspect}){
 const [status,note]=useState(''),[busy,wait]=useState(false),[rank,setRank]=useState(null),[page,setPage]=useState(0)
 const options=useMemo(()=>leads(files,new Set(missing.map(([n])=>n.path))),[files,missing])
 const batch=options.slice(page*24,page*24+24)
 async function review(){
  wait(true);note('Reviewing references…')
  try{
   const result=await api('relations','POST',{candidates:batch.map(({source,target,line,token})=>({source,target,line,token}))})
   setRank(result.selected)
   note(result.model+' · '+result.selected.length+' suggestions · verify in source')
  }catch(e){note(e.message+' Local evidence remains available.')}
  finally{wait(false)}
 }
 return <div className="proofs archEvidence">
 <b>Relationship investigator · {options.length} leads</b>
 <p>These filenames occur in other files. Review sends up to 24 path pairs, line numbers and matched names to the configured model. Suggestions never create automatic links.</p>
 <button disabled={busy||!batch.length} onClick={review}>Review with agent</button>
 {rank&&<button onClick={()=>{setRank(null);note('')}}>All leads</button>}
 {options.length>24&&<button disabled={busy} onClick={()=>{setPage((page+1)%Math.ceil(options.length/24));setRank(null);note('')}}>Next group</button>}
 <p role="status">{status}</p>
 {(rank?rank.map(i=>batch[i]):batch).filter(Boolean).map(r=><div key={r.source+' '+r.target}>
 <button onClick={()=>inspect({...r,name:r.token,path:r.source,kind:'config',children:[]})}>{r.source}:{r.line}</button> mentions <button onClick={()=>inspect(index[r.target])}>{r.target}</button>
 </div>)}</div>
}