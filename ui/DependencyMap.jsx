import {dragPositions} from './storage.mjs'
import React,{useMemo} from 'react'
import Flow,{Background,Controls,MarkerType} from 'reactflow'
import dagre from '@dagrejs/dagre'

export default function DependencyMap({layoutPositions,arrange,index,items,links,active,visit,expanded,toggle}){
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
  if(vertices.size>130)return null
  function edge(from,to,type){
   const source=owners.get(from),target=owners.get(to)
   if(!source||!target||source===target)return
   const id=JSON.stringify([source,target,type])
   if(arcs.has(id)){arcs.get(id).count++;return}
   arcs.set(id,{source,target,type,count:1,id})
  }
  for(const path of owners.keys())for(const ref of index[path].refs)edge(path,ref,'imports')
  for(const [key,paths] of Object.entries(links))for(const path of paths)edge(key.split(':')[0],path,'reads')
  const layout=new dagre.graphlib.Graph().setGraph({ranksep:64,nodesep:24}).setDefaultEdgeLabel(()=>({}))
  const ids=new Map([...vertices.keys()].map((key,i)=>[key,'module'+i]))
  for(const id of ids.values())layout.setNode(id,{width:172,height:56})
  for(const {source,target} of arcs.values())layout.setEdge(ids.get(source),ids.get(target))
  dagre.layout(layout)
  const nodes=[...vertices].map(([key,{item,count}])=>{
   const id=ids.get(key),{x,y}=layout.node(id)
   return {id,position:{x:x-86,y:y-28},className:active===key?'active':'',data:{item,label:<div title={key}><strong>{item.kind==='folder'?'+ ':''}{item.name}</strong><small>{item.kind==='folder'?count+' files':item.kind==='binary'?'Binary':key.includes('/')?key.slice(0,key.lastIndexOf('/')):'Root module'}</small></div>}}
  })
  const edges=[...arcs.values()].map(({id,source,target,type,count})=>({
   id,source:ids.get(source),target:ids.get(target),label:type+(count>1?' × '+count:''),markerEnd:{type:MarkerType.ArrowClosed},
   style:{stroke:type==='imports'?'#88b7fd':'#65ebcc',strokeWidth:2},labelStyle:{fill:'#bdeee5'},labelBgStyle:{fill:'#112436'}
  }))
  return {nodes,edges}
 },[items,links,expanded,index,active])
 if(!map)return <p>More than 130 visible modules. Search for a folder or use LLD to browse the entire tree.</p>
 if(!map.nodes.length)return <p>No matching files</p>
 return <div className="canvas dependencyMap"><Flow key={JSON.stringify(map.nodes.map(n=>n.data.item.path))} {...map} nodes={map.nodes.map(n=>({...n,width:172,height:56,position:layoutPositions[n.data.item.path]||n.position}))} nodesDraggable onNodesChange={changes=>arrange(prev=>dragPositions(prev,changes,id=>map.nodes.find(n=>n.id===id).data.item.path))} nodesConnectable={false} deleteKeyCode={null} fitView fitViewOptions={{padding:.17}} onNodeClick={(_,n)=>{
  const item=n.data.item
  if(item.kind==='folder')toggle(item.path)
  else visit(item,false)
 }}><Background color="#354759" gap={18}/><Controls showInteractive={false}/></Flow></div>
}
