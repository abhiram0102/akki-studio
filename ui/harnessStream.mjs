import {connections} from './connections.mjs'
import {eligible} from './eligible.mjs'
import {plan} from './trace.mjs'

export function project(files,index,graph,symbol,trace){
 const base=trace?.base||''
 const relative=p=>p.slice(base.length)
 const source=Object.fromEntries(Object.entries(files).filter(([p,v])=>p.startsWith(base)&&eligible(p,v)).map(([p,v])=>[relative(p),v]))
 const links=new Set()
 function add(a,b){
  if(a!==b&&a.startsWith(base)&&b.startsWith(base)&&Object.hasOwn(source,relative(a))&&Object.hasOwn(source,relative(b)))
   links.add(JSON.stringify([relative(a),relative(b)]))
 }
 for(const e of connections(files,index))add(e.from,e.to)
 for(const e of graph.edges)add(graph.nodes.get(e.source).path,graph.nodes.get(e.target).path)
 if(!symbol.path.startsWith(base)||!Object.hasOwn(source,relative(symbol.path)))throw Error('Select an eligible source under the execution root.')
 return {files:source,focus:relative(symbol.id),links:[...links].map(x=>JSON.parse(x)),
  trace:trace?{...plan(graph,trace.selected,trace.wires,trace.custom),input:JSON.parse(trace.input),parallel:trace.parallel}:null}
}

export async function streamRun(path,body,signal,receive){
 const response=await fetch(path==='benchmark'||path.startsWith('team/')?'/api/protected/'+path:'/api/protected/assistant/'+path,{method:'POST',signal,
  headers:{'Content-Type':'application/json','X-Studio-Client':'1'},body:JSON.stringify(body)})
 if(!response.ok){
  const detail=(await response.json().catch(()=>({}))).detail
  throw Error(typeof detail==='string'?detail:detail?.[0]?.msg||'Check the selected files and request.')
 }
 const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
 let buffer='',finished=false
 try{
  while(true){
   const {done,value}=await reader.read()
   if(done)break
   buffer+=value
   let boundary
   while((boundary=buffer.indexOf('\n\n'))>=0){
    const [event,data]=buffer.slice(0,boundary).split('\n')
    buffer=buffer.slice(boundary+2)
    const kind=event.slice(7),payload=JSON.parse(data.slice(6))
    if(kind==='error')throw Error(payload.message)
    if(kind==='done'||kind==='approval_required')finished=true
    receive(kind,payload)
   }
  }
  if(!finished)throw Error('Stream ended before a terminal event.')
 }finally{reader.releaseLock()}
}
export async function fingerprint(files,base){
 const rows=Object.keys(files).sort().filter(p=>p.startsWith(base)&&eligible(p,files[p])).map(p=>[p,files[p]])
 const bytes=new TextEncoder().encode(JSON.stringify(rows))
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('')
}
