import {flatten,moduleName} from './repository.mjs'

export function callIndex(index,base=''){
 const nodes=new Map(),edges=[]
 for(const [path,root] of Object.entries(index)){
  if(!path.startsWith(base)||!path.endsWith('.py'))continue
  for(const fn of flatten(root)){
   if(fn.kind!=='function'||!fn.qual)continue
   const id=path+':'+fn.qual
   nodes.set(id,{...fn,id,module:moduleName(path.slice(base.length)),next:new Set(),prev:new Set()})
  }
 }
 for(const fn of nodes.values()){
  function scan(n){
   for(const c of n.children){
    if(c.kind==='function'||c.kind==='class')continue
    if(c.kind==='call'){
     const parts=c.name.split('.')
     let symbol=c.symbol
     if(parts[0]==='self'||parts[0]==='cls')symbol=[...fn.qual.split('.').slice(0,-1),c.symbol].join('.')
     else if(parts.length>1&&c.target===fn.path)symbol=c.name
     const local=fn.id+'.'+symbol
     const dest=nodes.get(local)||nodes.get(c.target+':'+symbol)
     if(dest&&dest!==fn&&!fn.next.has(dest.id)){
      fn.next.add(dest.id);dest.prev.add(fn.id)
      edges.push({source:fn.id,target:dest.id,line:c.line})
     }
    }
    scan(c)
   }
  }
  scan(fn)
 }
 return {nodes,edges}
}

export function reachable(nodes,starts,field='next',limit=128){
 const seen=new Set(starts)
 for(const id of seen)for(const child of nodes.get(id)?.[field]||[]){
  if(seen.size>=limit)return seen
  seen.add(child)
 }
 return seen
}

export function plan(graph,selected,wires,custom){
 const ids=[...selected]
 if(!ids.length||ids.length>128)throw Error('Select between 1 and 128 functions.')
 const roots=custom?ids:ids.filter(id=>{
  const upstream=reachable(graph.nodes,[id],'prev',graph.nodes.size)
  return !ids.some(other=>other!==id&&upstream.has(other))
 })
 if(!custom&&roots.length){
  const covered=reachable(graph.nodes,roots,'next',graph.nodes.size)
  if(ids.some(id=>!covered.has(id)))throw Error('Recursive selection. Select one entry per recursive group.')
 }
 if(!roots.length)throw Error('Recursive selection. Select the entry function alone.')
 const steps=roots.map(id=>{
  const n=graph.nodes.get(id)
  return [n.module,n.qual]
 })
 const edges=custom?wires.filter(e=>selected.has(e.source)&&selected.has(e.target)).map(e=>[ids.indexOf(e.source),ids.indexOf(e.target)]):[]
 if(custom){
  const done=new Set()
  while(done.size<ids.length){
   const i=ids.findIndex((_,i)=>!done.has(i)&&edges.every(([a,b])=>b!==i||done.has(a)))
   if(i<0)throw Error('Remove the cycle before running custom connections.')
   done.add(i)
  }
 }
 return {steps,edges}
}

export async function streamTrace(body,receive){
 const response=await fetch('/api/protected/python-studio',{method:'POST',headers:{'Content-Type':'application/json','X-Studio-Client':'1'},body:JSON.stringify({...body,mode:'trace'})})
 if(!response.ok)throw Error((await response.json().catch(()=>({}))).detail||'Could not start trace')
 const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
 let buffer='',done=false
 for(;;){
  const chunk=await reader.read()
  if(chunk.done)break
  buffer+=chunk.value
  const lines=buffer.split('\n');buffer=lines.pop()
  for(const line of lines){
   if(!line)continue
   const event=JSON.parse(line)
   if(event.kind==='done')done=true
   receive(event)
  }
 }
 if(!done)throw Error('Trace interrupted before completion.')
}
