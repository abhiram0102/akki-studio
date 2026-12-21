import RouteMap from './RouteMap.jsx'
import RelationReview from './RelationReview.jsx'
import Horizon from './Horizon.jsx'
import {FileCode2,FileBox,Layers,Server,Monitor,GitFork,ChevronRight} from 'lucide-react'
import {dragPositions} from './storage.mjs'
import {flatten} from './repository.mjs'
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

const meaning={
 navigation:'Navigates to a local page','file reference':'Uses a relative filename · working directory unverified','path suffix':'Matches an environment-relative suffix · variable unresolved',
 documentation:'Mentions a local file in documentation', 'script reference':'References a file in a script',
 script:'Loads a browser script',stylesheet:'Loads a stylesheet',
 import:'Loads a local module', 're-export':'Exposes exports from another module',
 call:'Calls an imported symbol with a matching definition',render:'Uses an imported JSX component',
 'route match':'Matches one declared HTTP method and path',build:'Selects a Docker build directory',
 command:'Names a file in the container command',copy:'Copies a file into an image',
 path:'Constructs a local file path', 'linked artifact':'Linked by the workspace user'
}
const ink={call:'#7ed9c2',render:'#91c9fa',import:'#b3a9ff','route match':'#f6d192'}
function explain(root){
 if(root.warning)return 'Parser warning · '+root.warning
 if(root.kind==='binary')return 'Binary asset · link manually'
 const missing=flatten(root).filter(n=>n.kind==='import'&&!n.target&&!n.modules?.length)
 if(missing.length)return 'External or unresolved · '+missing.map(n=>n.spec||n.name).join(', ').slice(0,160)
 return /\.(py|[cm]?[jt]sx?)$/i.test(root.path)?'No resolved cross-file reference':'No supported reference found in this format'
}
export default function DependencyMap({files,layoutPositions,arrange,index,items,links,active,visit,expanded,toggle}){
 const [selected,choose]=useState(''),[audit,show]=useState(false),[filter,setFilter]=useState('')
 const [diagram,setDiagram]=useState(null),[proofFilter,findProof]=useState('')
 const [reason,setReason]=useState('')
 const [routes,setRoutes]=useState(false)
 const [review,investigate]=useState(false)
 React.useEffect(()=>investigate(false),[files])
 const [focus,setFocus]=useState(false),[kind,setKind]=useState(''),[page,setPage]=useState(0)
 const evidence=useMemo(()=>{
  const rows=connections(files,index)
  for(const [key,paths] of Object.entries(links))for(const path of paths){
   const from=key.split(':')[0]
   if(index[from]&&index[path])rows.push({from,to:path,type:'linked artifact',node:index[from],dest:index[path]})
  }
  return rows
 },[files,index,links])
 const missing=useMemo(()=>{
  const seen=new Set(evidence.flatMap(r=>[r.from,r.to]))
  return Object.values(index).filter(n=>!seen.has(n.path)).map(n=>[n,explain(n)])
 },[index,evidence])
 function reset(){setRoutes(false);investigate(false);setDiagram(null);findProof('');choose('');setPage(0);show(false)}
 function inspect(n){reset();visit(n,false,true);setFocus(true)}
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
  if(focus){
   for(const item of Object.values(index)){
    owners.set(item.path,item.path)
    vertices.set(item.path,{item,count:1})
   }
  }else for(const item of items)walk(item,null)
  for(const row of evidence){
   if(kind&&kind!==row.type)continue
   const source=owners.get(row.from),target=owners.get(row.to)
   if(!source||!target||focus&&source!==active&&target!==active)continue
   if(source===target){
    const v=vertices.get(source)
    v.internal=(v.internal||0)+1
    continue
   }
   const id=JSON.stringify([source,target])
   if(!arcs.has(id))arcs.set(id,{source,target,id,proofs:[]})
   arcs.get(id).proofs.push(row)
  }
  const counts=new Map()
  for(const {source,target,proofs} of arcs.values())for(const key of [source,target])
   counts.set(key,(counts.get(key)||0)+proofs.length)
  const ranked=[...vertices.keys()].filter(k=>(counts.has(k)||vertices.get(k).internal)&&(!focus||k!==active))
   .sort((a,b)=>(counts.get(b)||0)-(counts.get(a)||0))
  const limit=focus?6:12,pages=Math.max(1,Math.ceil(ranked.length/limit)),offset=Math.min(page,pages-1)*limit
  const visible=new Set(ranked.slice(offset,offset+limit))
  if(focus)visible.add(active)
  // Retain the strongest counterpart when a page boundary cuts an edge.
  for(const key of [...visible]){
   const incident=[...arcs.values()].filter(a=>a.source===key||a.target===key)
   if(incident.length&&!incident.some(a=>visible.has(a.source)&&visible.has(a.target))){
    const best=incident.sort((a,b)=>b.proofs.length-a.proofs.length)[0]
    visible.add(best.source);visible.add(best.target)
   }
  }
  for(const key of vertices.keys())if(!visible.has(key))vertices.delete(key)
  for(const [id,a] of arcs)if(!visible.has(a.source)||!visible.has(a.target))arcs.delete(id)
  if(!vertices.size)return {nodes:[],edges:[],arcs,pages,total:ranked.length}
  const layout=new dagre.graphlib.Graph().setGraph({ranksep:78,nodesep:46}).setDefaultEdgeLabel(()=>({}))
  const ids=new Map([...vertices.keys()].map((key,i)=>[key,'module'+i]))
  for(const id of ids.values())layout.setNode(id,{width:198,height:66})
  for(const {source,target} of arcs.values())layout.setEdge(ids.get(source),ids.get(target),{width:154,height:18,labelpos:"c"})
  dagre.layout(layout)
  const nodes=[...vertices].map(([key,{item,count,internal}])=>{
   const id=ids.get(key),{x,y}=layout.node(id)
   const folder=item.kind==='folder'
   const Icon=folder?(/backend|api|server/i.test(key)?Server:/client|ui|frontend/i.test(key)?Monitor:Layers):item.kind==='binary'?FileBox:FileCode2
   const tone=/client|ui|frontend/i.test(key)?'aqua':/backend|api|server/i.test(key)?'amber':/studio|test/i.test(key)?'lilac':'sky'
   return {id,position:{x:x-99,y:y-33},className:tone+(active===key||folder&&active.startsWith(key)?' active':''),data:{item,internal,label:<div className={'moduleLabel '+item.kind} title={key}>
    <i><Icon/></i><div><strong>{item.name}</strong><small>{folder?count+' files'+(internal?' · '+internal+' internal':''):item.kind==='binary'?'Binary':key.includes('/')?key.slice(0,key.lastIndexOf('/')):'Root module'}</small></div>{folder&&<ChevronRight/>}
   </div>}}
  })
  const edges=[...arcs.values()].map(({id,source,target,proofs})=>{
   const types=[...new Set(proofs.map(p=>p.type))]
   const type=types[0],color=types.length>1?'#c1d6ea':ink[type]||'#e8c48f'
   return {
   id,type:'module',data:{...layout.edge(ids.get(source),ids.get(target)),start:layout.node(ids.get(source)),end:layout.node(ids.get(target))},
   source:ids.get(source),target:ids.get(target),label:types.length>1?proofs.length+' refs · '+types.length+' kinds':type+(proofs.length>1?' ×'+proofs.length:''),animated:false,markerEnd:{type:MarkerType.ArrowClosed,color},
   style:{stroke:color,strokeDasharray:types.length===1&&type==='route match'?'6 4':undefined,strokeWidth:2},labelStyle:{fill:color},labelBgStyle:{fill:'#112436'}
  }})
  return {nodes,edges,arcs,pages,total:ranked.length}
 },[items,expanded,active,focus,index,kind,page,evidence])
 const arc=map.arcs.get(selected)
 const reasons=new Map()
 for(const [,why] of missing){
  const label=why.split(' · ')[0]
  reasons.set(label,(reasons.get(label)||0)+1)
 }
 const matches=missing.filter(([n,why])=>(!reason||why.split(' · ')[0]===reason)&&n.path.toLowerCase().includes(filter.toLowerCase()))
 const graphMode=diagram??(map.nodes.length<=4)
 const proofs=arc?.proofs.filter(r=>[r.from,r.to,r.detail,r.type].join(' ').toLowerCase().includes(proofFilter.toLowerCase()))||[]
 const current=Math.min(page,map.pages-1)
 return <>
 <div className="mapInfo graphStats archTools">
 <GitFork size={14}/>
 <button aria-pressed={!routes&&!focus} onClick={()=>{reset();setFocus(false)}}>Architecture</button>
 <button aria-pressed={!routes&&focus} onClick={()=>{reset();setFocus(true)}}>Around file</button>
 <button aria-pressed={routes} onClick={()=>{reset();setRoutes(true)}}>HTTP paths</button>
 {!routes&&<><button onClick={()=>setDiagram(!graphMode)}>{graphMode?'List':'Diagram'}</button>
 <select aria-label="Relationship" value={kind} onChange={e=>{reset();setKind(e.target.value)}}>
 <option value="">All relations</option>
 {[...new Set(evidence.map(r=>r.type))].sort().map(t=><option key={t}>{t}</option>)}
 </select>
 <button aria-pressed={audit} onClick={()=>{choose('');investigate(false);show(!audit)}}>Unlinked {missing.length}</button>
 <button aria-pressed={review} onClick={()=>{choose('');show(false);investigate(!review)}}>Investigate</button>
 {map.pages>1&&<><button disabled={!current} onClick={()=>{choose('');setPage(current-1)}}>←</button>{current+1}/{map.pages}<button disabled={current+1>=map.pages} onClick={()=>{choose('');setPage(current+1)}}>→</button></>}
 </>}
 </div>
 {routes?<RouteMap rows={evidence} files={files} index={index} inspect={inspect}/>:<>
 <div className="archHint">{focus?active+' · '+map.total+(map.total===1?' neighbor':' neighbors'):map.total+' linked groups and files'} · {meaning[kind]||'Source → dependency · select an arrow for evidence'}</div>
 {review&&<RelationReview files={files} index={index} missing={missing} inspect={inspect}/>}
 {audit&&<div className="proofs archEvidence">
 <select value={reason} aria-label="Reason for missing links" onChange={e=>setReason(e.target.value)}>
 <option value="">All reasons</option>
 {[...reasons].map(([why,count])=><option value={why} key={why}>{why} ({count})</option>)}
 </select>
 <input placeholder="Search unlinked paths" value={filter} onChange={e=>setFilter(e.target.value)}/>
 {!matches.length&&<p>No matching paths</p>}
 {matches.slice(0,100).map(([n,why])=><div key={n.path}><button onClick={()=>inspect(n)}>{n.path}</button> {why}</div>)}
 {matches.length>100&&'First 100 shown. Narrow the search.'}</div>}
 {arc&&<div className="proofs archEvidence"><button onClick={()=>choose('')}>Close</button> {arc.proofs.length} references · static evidence only
 {arc.proofs.length>5&&<input placeholder="Find path, symbol or route" value={proofFilter} onChange={e=>findProof(e.target.value)}/>}
 {!proofs.length&&<p>No matching references</p>}
 {proofs.slice(0,100).map(({node,dest,type,detail},i)=><div key={i}><b style={{color:ink[type]}}>{meaning[type]}</b> {detail}<br/>
 <button onClick={()=>inspect(node)}>{node.path}:{node.line}</button> → <button onClick={()=>inspect(dest)}>{dest.path}:{dest.line}</button>
 <code>{typeof files[node.path]==='string'&&files[node.path].slice(node.from,Math.min(node.to,node.from+140))}</code></div>)}
 {proofs.length>100&&'First 100 shown. Narrow the search.'}</div>}
 {!map.edges.length&&<div className="archHint">{focus&&!map.total&&!kind&&index[active]?explain(index[active]):map.nodes.length&&!focus?'Expand a folder to reveal its internal links.':'No matching connections in this view. Check filters or Unlinked.'}</div>}
 {!graphMode?<div className="archList">
 {[...map.arcs.values()].sort((a,b)=>b.proofs.length-a.proofs.length).map(a=>{
  const counts=new Map()
  for(const row of a.proofs)counts.set(row.type,(counts.get(row.type)||0)+1)
  return <section key={a.id} className={selected===a.id?'inspected':''}>
   {[a.source,null,a.target].map((key,i)=>{
    if(!key)return <button key="arrow" className="archArrow" title="Inspect references" onClick={()=>{investigate(false);show(false);findProof('');choose(a.id)}}>⟶</button>
    const item=map.nodes.find(n=>n.data.item.path===key).data.item
    return <button key={key} title={key} onClick={()=>item.kind==='folder'?(reset(),toggle(key)):inspect(item)}>
     {item.kind==='folder'?<Layers size={15}/>:<FileCode2 size={15}/>}{item.name}
    </button>
   })}
   <button className="archKinds" onClick={()=>{investigate(false);show(false);findProof('');choose(a.id)}}>
    {[...counts].map(([t,n])=><span key={t} style={{color:ink[t]||'#e8c48f'}}>{n} {t}</span>)}<ChevronRight size={14}/>
   </button>
  </section>
 })}
 {map.nodes.filter(n=>n.data.item.kind==='folder').map(n=><button className="archExpand" key={n.id} onClick={()=>{reset();toggle(n.data.item.path)}}>Explore {n.data.item.path} · {n.data.internal||0} internal references</button>)}
 </div>:<div className="canvas dependencyMap"><Horizon/><Flow edgeTypes={edgeTypes} onEdgeClick={(_,edge)=>{investigate(false);show(false);findProof("");choose(edge.id)}} onPaneClick={()=>choose('')}  key={JSON.stringify([map.nodes.map(n=>n.data.item.path),map.edges.map(e=>e.id)])} edges={map.edges} nodes={map.nodes.map(n=>({...n,width:198,height:66,position:layoutPositions[(focus?'around:'+active+':':'')+n.data.item.path]||n.position}))} nodesDraggable onNodesChange={changes=>arrange(prev=>dragPositions(prev,changes,id=>(focus?'around:'+active+':':'')+map.nodes.find(n=>n.id===id).data.item.path))} nodesConnectable={false} deleteKeyCode={null} minZoom={.07} fitView fitViewOptions={{padding:.1,maxZoom:1.15}} onNodeClick={(_,n)=>{
  const item=n.data.item
  if(item.kind==='folder'){reset();toggle(item.path)}
  else inspect(item)
 }}><FitPane/><Background color="#354759" gap={22}/><Controls position="top-left" orientation="horizontal" showInteractive={false}/></Flow></div>}</>}</>
}
