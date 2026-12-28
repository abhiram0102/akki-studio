import React,{useMemo,useState} from 'react'
import {affected,routeBetween} from './journey.mjs'
const id=r=>r.node.path+':'+r.node.line+' · '+(r.node.qual||r.node.name)
function Pick({records,label,value,set}){
 const [q,search]=useState('')
 const hits=q&&records.filter(r=>id(r).toLowerCase().includes(q.toLowerCase())).slice(0,12)
 return <div><small>{label} · {value?id(value):'Choose a function'}</small>
 <input aria-label={label+' function'} value={q} placeholder={'Search '+label.toLowerCase()+' function'} onChange={e=>search(e.target.value)}/>
 {hits&&hits.map((r,i)=><button key={i} onClick={()=>{set(r);search('')}}>{id(r)}</button>)}</div>
}
export default function Paths({graph,initial,visit}){
 const records=useMemo(()=>[...graph.records.values()],[graph])
 const [a,start]=useState(null),[b,end]=useState(null)
 const from=graph.records.has(a?.node)?graph.records.get(a.node):initial
 const to=b&&graph.records.get(b.node)
 const path=useMemo(()=>routeBetween(from,to),[from,to])
 const impact=useMemo(()=>from?affected(from):[],[from])
 return <details className="pathFinder"><summary>Find a call path or check impact</summary>
 <Pick records={records} label="From" value={from} set={start}/>
 <Pick records={records} label="To" value={to} set={end}/>
 {from&&to&&(path?<><small>{path.length} hops · shortest resolved path</small>{path.map((e,i)=><div key={i}><button onClick={()=>visit(e.site)}>L{e.site.line} · {e.label} · {id(e.caller)}</button><button onClick={()=>visit(e.callee.node)}>→ {id(e.callee)}</button></div>)}</>:<p>No resolved path. Dynamic calls may be missing.</p>)}
 {from&&<details><summary>{impact.length} possible upstream callers in {new Set(impact.map(r=>r.node.path)).size} files</summary>
 <small>Static reachability includes candidate HTTP routes. Verify with a trace.</small>
 {impact.slice(0,150).map((r,i)=><button key={i} onClick={()=>visit(r.node)}>{id(r)}</button>)}{impact.length>150&&<small>First 150 shown</small>}</details>}
 </details>
}
