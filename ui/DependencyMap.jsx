import {FileCode2,Folder,FileBox} from 'lucide-react'
import {dragPositions} from './storage.mjs'
import {connections} from './connections.mjs'
import React,{useMemo,useState} from 'react'
import Flow,{Background,Controls,MarkerType} from 'reactflow'
import dagre from '@dagrejs/dagre'

export default function DependencyMap({files,layoutPositions,arrange,index,items,links,active,visit,expanded,toggle}){
 const [selected,choose]=useState(''),[all,show]=useState(false)
 const evidence=useMemo(()=>connections(files,index),[files,index])
 const map=useMemo(()=>{
  const vertices=new Map(),owners=new Map(),arcs=new Map()
  function walk(item,parent){
   const folder=item.kind==='folder'
   if(folder&&!parent&&expanded.has(item.path)){
    for(const child of item.children)walk(child,null)
    return
   }
   const owner=parent||item.path
   if(!parent)vertices.set(owner,{item,count:0})
   if(folder)for(const child of item.children)walk(child,owner)
   else{owners.set(item.path,owner);vertices.get(owner).count++}
  }
  for(const item of items)walk(item,null)
  function edge({from,to,type,...proof}){
   const source=owners.get(from),target=owners.get(to)
   if(!source||!target)return
   if(source===target){vertices.get(source).internal=(vertices.get(source).internal||0)+1;return}
   const id=JSON.stringify([source,target])
   if(!arcs.has(id))arcs.set(id,{source,target,type,id,proofs:[]})
   arcs.get(id).proofs.push({type,...proof})
  }
  evidence.forEach(edge)
  for(const [key,paths] of Object.entries(links))for(const path of paths)edge({from:key.split(':')[0],to:path,type:'linked artifact',node:index[key.split(':')[0]],dest:index[path]})
  const connected=new Set([...arcs.values()].flatMap(a=>[a.source,a.target]))
  const isolated=[...vertices].filter(([key,v])=>!connected.has(key)&&!v.internal)
  const hidden=!all&&isolated.length<vertices.size?isolated.length:0
  if(hidden)for(const [key] of isolated)vertices.delete(key)
  if(vertices.size>130)return null
  const layout=new dagre.graphlib.Graph().setGraph({ranksep:78,nodesep:32}).setDefaultEdgeLabel(()=>({}))
  const ids=new Map([...vertices.keys()].map((key,i)=>[key,'module'+i]))
  for(const id of ids.values())layout.setNode(id,{width:198,height:66})
  for(const {source,target} of arcs.values())layout.setEdge(ids.get(source),ids.get(target))
  dagre.layout(layout)
  const nodes=[...vertices].map(([key,{item,count,internal}])=>{
   const id=ids.get(key),{x,y}=layout.node(id)
   return {id,position:{x:x-99,y:y-33},className:active===key?'active':'',data:{item,label:<div className={'moduleLabel '+item.kind} title={key}><i>{item.kind==='folder'?<Folder/>:item.kind==='binary'?<FileBox/>:<FileCode2/>}</i><div><strong>{item.name}</strong><small>{item.kind==='folder'?count+' files'+(internal?' · '+internal+' internal':''):item.kind==='binary'?'Binary':key.includes('/')?key.slice(0,key.lastIndexOf('/')):'Root module'}</small></div></div>}}
  })
  const edges=[...arcs.values()].map(({id,source,target,type,proofs})=>({
   id,source:ids.get(source),target:ids.get(target),label:type+(proofs.length>1?' +'+(proofs.length-1):''),animated:false,markerEnd:{type:MarkerType.ArrowClosed},
   style:{stroke:type==='import'?'#88b7fd':'#65ebcc',strokeDasharray:type==='route match'?'6 4':undefined,strokeWidth:2},labelStyle:{fill:'#bdeee5'},labelBgStyle:{fill:'#112436'}
  }))
  return {nodes,edges,arcs,hidden}
 },[items,links,expanded,index,active,all,evidence])
 if(!map)return <p>{all&&<button onClick={()=>show(false)}>Focus connections</button>}More than 130 visible modules. Search for a folder or use Files to browse the entire tree.</p>
 if(!map.nodes.length)return <p>No matching files</p>
 const arc=map.arcs.get(selected)
 return <>
 <div className="mapInfo">
 <span>{map.edges.length?map.edges.length+' connections':'No links between visible groups · expand to inspect'}</span>
 {!!map.hidden&&<button onClick={()=>show(true)}>Show {map.hidden} unlinked</button>}
 {all&&<button onClick={()=>show(false)}>Focus connections</button>}
 </div>
 {arc&&<div className="proofs"><button onClick={()=>choose('')}>Close</button> Static evidence · execution unverified
 {arc.proofs.map(({node,dest,type,detail},i)=><div key={i}><b>{type} {detail}</b> <button onClick={()=>visit(node,false)}>{node.path}:{node.line}</button> → <button onClick={()=>visit(dest,false)}>{dest.path}:{dest.line}</button></div>)}</div>}
 <div className="canvas dependencyMap"><Flow onEdgeClick={(_,edge)=>choose(edge.id)} onPaneClick={()=>choose('')}  key={JSON.stringify([map.nodes.map(n=>n.data.item.path),map.edges.map(e=>e.id)])} {...map} nodes={map.nodes.map(n=>({...n,width:198,height:66,position:layoutPositions[n.data.item.path]||n.position}))} nodesDraggable onNodesChange={changes=>arrange(prev=>dragPositions(prev,changes,id=>map.nodes.find(n=>n.id===id).data.item.path))} nodesConnectable={false} deleteKeyCode={null} fitView fitViewOptions={{padding:.24,maxZoom:1.25}} onNodeClick={(_,n)=>{
  const item=n.data.item
  if(item.kind==='folder')toggle(item.path)
  else visit(item,false)
 }}><Background color="#354759" gap={18}/><Controls position="top-left" orientation="horizontal" showInteractive={false}/></Flow></div></>
}
