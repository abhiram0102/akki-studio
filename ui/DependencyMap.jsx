import Horizon from './Horizon.jsx'
import {FileCode2,FileBox,Layers,Server,Monitor,GitFork,ChevronRight} from 'lucide-react'
import {dragPositions} from './storage.mjs'
import {connections} from './connections.mjs'
import React,{useMemo,useState} from 'react'
import Flow,{Background,Controls,MarkerType,BaseEdge,getBezierPath,useReactFlow,useStore} from 'reactflow'
import dagre from '@dagrejs/dagre'

// Use the reserved lane for edges that cross intermediate ranks.
// Once a module moves, follow the live handle coordinates instead.
function ModuleEdge({data,sourceX,sourceY,targetX,targetY,sourcePosition,targetPosition,...props}){
 const {x,y,start,end}=data
 const routed=Math.abs(targetY-sourceY)>210 && Math.abs(sourceX-start.x)<3 &&
  Math.abs(targetX-end.x)<3 && Math.abs(sourceY-start.y-33)<5 && Math.abs(targetY-end.y+33)<5
 const [path,labelX,labelY]=getBezierPath({sourceX,sourceY,targetX,targetY,sourcePosition,targetPosition})
 const lane='M '+sourceX+' '+sourceY+' C '+sourceX+' '+(sourceY+62)+' '+x+' '+(y-110)+' '+x+' '+y+
  ' S '+targetX+' '+(targetY-62)+' '+targetX+' '+targetY
 return <BaseEdge {...props} path={routed?lane:path} labelX={routed?x:labelX} labelY={routed?y:labelY}/>
}
const edgeTypes={module:ModuleEdge}

// Fit after the split pane settles, without resetting zoom on edits or node drags.
function FitPane(){
 const {fitView}=useReactFlow()
 const width=useStore(s=>s.width),height=useStore(s=>s.height)
 React.useEffect(()=>{
  if(!width||!height)return
  const frame=requestAnimationFrame(()=>fitView({padding:.1,maxZoom:1.15}))
  return ()=>cancelAnimationFrame(frame)
 },[width,height,fitView])
 return null
}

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
  const layout=new dagre.graphlib.Graph().setGraph({ranksep:78,nodesep:46}).setDefaultEdgeLabel(()=>({}))
  const ids=new Map([...vertices.keys()].map((key,i)=>[key,'module'+i]))
  for(const id of ids.values())layout.setNode(id,{width:198,height:66})
  for(const {source,target} of arcs.values())layout.setEdge(ids.get(source),ids.get(target),{width:96,height:18,labelpos:"c"})
  dagre.layout(layout)
  const nodes=[...vertices].map(([key,{item,count,internal}])=>{
   const id=ids.get(key),{x,y}=layout.node(id)
   const folder=item.kind==='folder'
   const Icon=folder?(/backend|api|server/i.test(key)?Server:/client|ui|frontend/i.test(key)?Monitor:Layers):item.kind==='binary'?FileBox:FileCode2
   const tone=/client|ui|frontend/i.test(key)?'aqua':/backend|api|server/i.test(key)?'amber':/studio|test/i.test(key)?'lilac':'sky'
   return {id,position:{x:x-99,y:y-33},className:tone+(active===key||folder&&active.startsWith(key)?' active':''),data:{item,label:<div className={'moduleLabel '+item.kind} title={key}>
    <i><Icon/></i><div><strong>{item.name}</strong><small>{folder?count+' files'+(internal?' · '+internal+' links':''):item.kind==='binary'?'Binary':key.includes('/')?key.slice(0,key.lastIndexOf('/')):'Root module'}</small></div>{folder&&<ChevronRight/>}
   </div>}}
  })
  const edges=[...arcs.values()].map(({id,source,target,type,proofs})=>({
   id,type:'module',data:{...layout.edge(ids.get(source),ids.get(target)),start:layout.node(ids.get(source)),end:layout.node(ids.get(target))},
   source:ids.get(source),target:ids.get(target),label:type+(proofs.length>1?' ×'+proofs.length:''),animated:false,markerEnd:{type:MarkerType.ArrowClosed},
   style:{stroke:type==='import'?'#9ea9f6':'#7ed9c2',strokeDasharray:type==='route match'?'6 4':undefined,strokeWidth:2},labelStyle:{fill:'#bdeee5'},labelBgStyle:{fill:'#112436'}
  }))
  return {nodes,edges,arcs,hidden}
 },[items,links,expanded,index,active,all,evidence])
 if(!map)return <p>{all&&<button onClick={()=>show(false)}>Focus connections</button>}More than 130 visible modules. Search for a folder or use Files to browse the entire tree.</p>
 if(!map.nodes.length)return <p>No matching files</p>
 const arc=map.arcs.get(selected)
 return <>
 <div className="mapInfo graphStats">
 <GitFork size={14}/><span>{map.edges.length?map.edges.length+' connections':'No links between visible groups · expand to inspect'}</span>
 {!!map.hidden&&<button onClick={()=>show(true)}>Show {map.hidden} unlinked</button>}
 {all&&<button onClick={()=>show(false)}>Focus connections</button>}
 </div>
 {arc&&<div className="proofs"><button onClick={()=>choose('')}>Close</button> Static evidence · execution unverified
 {arc.proofs.map(({node,dest,type,detail},i)=><div key={i}><b>{type} {detail}</b> <button onClick={()=>visit(node,false)}>{node.path}:{node.line}</button> → <button onClick={()=>visit(dest,false)}>{dest.path}:{dest.line}</button></div>)}</div>}
 <div className="canvas dependencyMap"><Horizon/><Flow edgeTypes={edgeTypes} onEdgeClick={(_,edge)=>choose(edge.id)} onPaneClick={()=>choose('')}  key={JSON.stringify([map.nodes.map(n=>n.data.item.path),map.edges.map(e=>e.id)])} edges={map.edges} nodes={map.nodes.map(n=>({...n,width:198,height:66,position:layoutPositions[n.data.item.path]||n.position}))} nodesDraggable onNodesChange={changes=>arrange(prev=>dragPositions(prev,changes,id=>map.nodes.find(n=>n.id===id).data.item.path))} nodesConnectable={false} deleteKeyCode={null} minZoom={.07} fitView fitViewOptions={{padding:.1,maxZoom:1.15}} onNodeClick={(_,n)=>{
  const item=n.data.item
  if(item.kind==='folder')toggle(item.path)
  else visit(item,false)
 }}><FitPane/><Background color="#354759" gap={22}/><Controls position="top-left" orientation="horizontal" showInteractive={false}/></Flow></div></>
}
