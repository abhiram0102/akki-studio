import React,{useMemo,useState} from 'react'
import {entryPath} from './projectRelations.mjs'
import {flatten} from './repository.mjs'

export default function RouteMap({rows,index,inspect,files}){
 const [query,filter]=useState(''),[selected,pick]=useState('')
 const routes=useMemo(()=>rows.filter(r=>r.type==='route match')
  .sort((a,b)=>Number(a.from.startsWith('.'))-Number(b.from.startsWith('.'))||a.detail.localeCompare(b.detail)),[rows])
 const options=routes.filter(r=>[r.from,r.to,r.detail].join(' ').toLowerCase().includes(query.toLowerCase()))
 const key=r=>r.from+'#'+r.node.from
 const chosen=options.find(r=>key(r)===selected)||options[0]
 const hops=useMemo(()=>chosen?entryPath(rows,chosen.from):[],[rows,chosen])
 if(!routes.length)return <div className="archHint">No unique HTTP matches. Use Requests to capture an instrumented app.</div>
 const step=(node,title,action,ix)=><button key={ix} onClick={()=>inspect(node)}><small>{action}</small><strong>{title}</strong><code>{node.path}:{node.line}</code></button>
 let fn,calls=[],read
 if(chosen){
  const root=index[chosen.to],at=root.children.indexOf(chosen.dest)
  const next=at>=0&&root.children.slice(at+1).find(n=>n.kind!=='decorator')
  if(next?.kind==='function')fn=next
  if(fn)calls=rows.filter(r=>r.type==='call'&&r.from===fn.path&&r.node.from>=fn.from&&r.node.to<=fn.to)
  const source=files[chosen.from],nearby=source.slice(chosen.node.to,chosen.node.to+400)
  const receiver=source.slice(Math.max(0,chosen.node.from-120),chosen.node.from).match(/(?:const|let|var)\s+(\w+)\s*=\s*await\s*$/)?.[1]
  if(receiver){
   const parse=flatten(index[chosen.from]).find(n=>n.kind==='call'&&n.from>=chosen.node.to&&n.from<chosen.node.to+nearby.length&&['json','text','blob','arrayBuffer'].some(method=>n.name===receiver+'.'+method))
   if(parse)read=parse
  }
 }
 return <div className="routeMap">
  <input type="search" placeholder="Find a method, route or path" value={query} onChange={e=>filter(e.target.value)}/>
  <small>{options.length} source matches · static paths · use Requests for runtime evidence</small>
  {!!chosen&&<><select aria-label="Endpoint path" value={key(chosen)} onChange={e=>pick(e.target.value)}>
   {options.map(r=><option key={key(r)} value={key(r)}>{r.detail} · {r.from}:{r.node.line}</option>)}
  </select>
  <div className="routeSteps">
   {hops.map((r,i)=>step(r.node,r.node.name,r.type,i))}
   {step(chosen.node,chosen.detail,'Browser request','request')}
   {step(fn||chosen.dest,fn?.name||chosen.dest.name,'Matched server route','endpoint')}
   {calls.map((r,i)=>step(r.dest,r.node.name,'Handler call site '+r.from+':'+r.node.line,'call'+i))}
   {read&&step(read,read.name+'()','Nearby response reader','reader')}
  </div></>}
 </div>
}