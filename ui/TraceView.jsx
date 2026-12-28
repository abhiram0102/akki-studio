import Guide from './Guide.jsx'
import {Timeline} from './AgentPanel.jsx'
import Horizon from './Horizon.jsx'
import {Braces,Check,GitFork,Maximize,Network,Sparkles,Waypoints,ChartNoAxesGantt} from 'lucide-react'
import {Play as StartIcon,ArrowLeft as BackIcon,Save as SaveIcon} from 'lucide-react'
import {dragPositions} from './storage.mjs'
import Assistant from './Assistant.jsx'
import React,{useState,useMemo,useEffect,useRef} from 'react'
import Flow,{Controls,Background,MarkerType} from 'reactflow'
import dagre from '@dagrejs/dagre'
import {callIndex,reachable,plan,streamTrace} from './trace.mjs'
import {encodeProject} from './repository.mjs'
import './trace.css'

const pretty=value=>JSON.stringify(value,null,2)
function position(ids,edges){
 const d=new dagre.graphlib.Graph().setGraph({ranksep:62,nodesep:26,rankdir:'TB',ranker:'longest-path'}).setDefaultEdgeLabel(()=>({}))
 for(const id of ids)d.setNode(id,{width:226,height:72})
 for(const e of edges)if(ids.has(e.source)&&ids.has(e.target))d.setEdge(e.source,e.target)
 dagre.layout(d)
 return new Map([...ids].map(id=>[id,{x:d.node(id).x-113,y:d.node(id).y-36}]))
}
export default function TraceView({linked,workspace,applyEdit,restored,saveGraph,notice,index,files,base,entry,input,edit,close,source}){
 const graph=useMemo(()=>callIndex(index,base),[index,base])
 if(restored&&[restored.center,...restored.selected,...restored.extra].some(id=>!graph.nodes.has(id)))restored=null
 const fallback=[...graph.nodes.values()].filter(n=>!n.qual.includes('.')).sort((a,b)=>b.next.size-a.next.size)[0]
 const initial=restored?.center||(graph.nodes.has(entry)?entry:fallback?.id)
 const [center,focus]=useState(initial),[selected,select]=useState(new Set(restored?.selected||(initial?[initial]:[])))
 const [origin,from]=useState('')
 const [custom,wireMode]=useState(restored?.custom||false),[wires,wire]=useState(restored?.wires||[]),[search,query]=useState('')
 const [recording,record]=useState([]),[cursor,seek]=useState(0),[playing,play]=useState(false),[speed,pace]=useState(420)
 const [busy,wait]=useState(false),[result,finish]=useState(null),[omitted,skip]=useState(0),[detail,inspect]=useState(initial)
 const [extra,include]=useState(new Set(restored?.extra||[])),[tab,panel]=useState('Values')
 const [positions,move]=useState(restored?.positions||{}),[parallel,schedule]=useState(restored?.parallel??true)
 useEffect(()=>{
  function save(e){
   if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){
    e.preventDefault()
    saveGraph(snapshot())
   }
  }
  window.addEventListener('keydown',save)
  return ()=>window.removeEventListener('keydown',save)
 })
 const snapshot=()=>({positions,parallel,custom,wires,selected:[...selected],center,extra:[...extra]})
 const [follow,track]=useState(false)
 const flow=useRef(),mounted=useRef(true)
 useEffect(()=>()=>{mounted.current=false},[])
 const events=useMemo(()=>custom?recording.filter(e=>e.parent==null):recording,[recording,custom])
 const frame=events[cursor]
 const key=e=>base+e.path+':'+e.name
 const trace=useMemo(()=>{
  const calls=new Map(),actual=new Map(),sequence=new Map(),rows=new Map()
  for(const e of events.slice(0,cursor+1)){
   const id=key(e)
   if(e.kind==='call'){
    calls.set(e.id,e)
    const parent=calls.get(e.parent)
    if(parent&&key(parent)!==id)actual.set(key(parent)+'→'+id,{source:key(parent),target:id})
    sequence.set(id,(sequence.get(id)||0)+1)
   }
   rows.set(id,{...calls.get(e.id),...e})
  }
  return {actual,sequence,rows,calls}
 },[cursor,events,base])
 const [overview,showAll]=useState(false)
 const visible=useMemo(()=>{
  const set=custom?new Set(selected):reachable(graph.nodes,[center,...selected].filter(Boolean),'next',overview?128:4)
  if(!custom)for(const id of extra)set.add(id)
  if(!custom)for(const e of events)if(graph.nodes.has(key(e)))set.add(key(e))
  return set
 },[center,selected,custom,extra,events,graph,overview])
 const arcs=useMemo(()=>{
  const list=custom?wires:graph.edges.filter(e=>visible.has(e.source)&&visible.has(e.target))
  const all=new Map(list.map(e=>[e.source+'→'+e.target,e]))
  if(!custom)for(const e of events){
   if(e.kind!=='call'||!e.parent)continue
   const caller=events.find(c=>c.kind==='call'&&c.id===e.parent)
   if(!caller||!visible.has(key(caller))||!visible.has(key(e))||key(e)===key(caller))continue
   const id=key(caller)+'→'+key(e)
   if(!all.has(id))all.set(id,{source:key(caller),target:key(e)})
  }
  return [...all.values()]
 },[graph,visible,wires,custom,events])
 const structure=JSON.stringify([[...visible],arcs.map(e=>[e.source,e.target])])
 const coords=useMemo(()=>position(visible,arcs),[structure])
 const nodes=[...visible].filter(id=>graph.nodes.has(id)).map(id=>{
  const n=graph.nodes.get(id),count=trace.sequence.get(id),step=trace.rows.get(id)
  const current=frame&&key(frame)===id
  return {id,width:226,height:72,position:positions[id]||coords.get(id),className:['functionCard',id===detail?'inspected':'',selected.has(id)?'chosen':'',count?'ran':'',current?'lit':'',step?.kind==='error'?'broken':''].join(' '),
  data:{label:<div className="traceLabel" title={id}><i>{selected.has(id)?<Check/>:<Braces/>}</i><strong>{n.qual}</strong><small>{n.path.split('/').pop()} · L{n.line}</small><small>{count?count+'× · '+(step.kind==='call'?'entered':step.kind==='error'?'error':step.ms+' ms'):result&&!custom&&cursor===events.length-1?'Not observed':n.next.size+' calls · '+n.prev.size+' callers'}</small></div>}}
 })
 const edges=arcs.map((e,i)=>{
  const id=e.source+'→'+e.target,seen=trace.actual.has(id)||custom&&trace.rows.has(e.target)
  const current=frame&&key(frame)===e.target&&(custom||key(trace.calls.get(frame.parent)||{})===e.source)
  return {...e,id,animated:!!current,markerEnd:{type:MarkerType.ArrowClosed,color:seen?'#63e7c7':'#7798bf'},style:{stroke:seen?'#63e7c7':'#7798bf',strokeWidth:current?3:1.7,strokeDasharray:seen||custom?'':'6 4'},label:custom?'arg '+arcs.slice(0,i+1).filter(a=>a.target===e.target).length:undefined,labelStyle:{fill:'#ddfffa'},labelBgStyle:{fill:'#213750'}}
 })
 useEffect(()=>{
  if(!playing)return
  if(cursor+1>=events.length){if(!busy)play(false);return}
  const timer=setTimeout(()=>seek(cursor+1),speed)
  return()=>clearTimeout(timer)
 },[cursor,playing,speed,events.length,busy])
 useEffect(()=>{
  if(!frame)return
  if(tab!=='AI')inspect(key(frame))
  const p=positions[key(frame)]||coords.get(key(frame)),api=flow.current
  if(p&&api&&follow)api.setCenter(p.x+113,p.y+36,{zoom:.87,duration:Math.min(240,speed)})
 },[frame,follow])
 const shown=trace.rows.get(detail),symbol=graph.nodes.get(detail)
 const inner=custom&&shown?recording.filter(e=>e.step===shown.step&&e.parent!=null&&e.kind!=='call'):[]
 const choices=[...graph.nodes.values()].filter(n=>n.id.toLowerCase().includes(search.toLowerCase())).sort((a,b)=>b.next.size-a.next.size).slice(0,70)
 function connect(source,target){
  if(source&&target&&source!==target&&!wires.some(e=>e.source===source&&e.target===target)){
   clear();wire([...wires,{source,target}])
  }
 }
 function clear(){
  record([]);seek(0);play(false);finish(null);skip(0)
 }
 function toggle(id){
  if(busy)return
  if(events.length)clear()
  inspect(id);play(false)
  const next=new Set(selected)
  if(next.has(id))next.delete(id);else next.add(id)
  select(next)
  if(custom&&!next.has(id))wire(wires.filter(w=>w.source!==id&&w.target!==id))
 }
 function open(id,append){
  if(!id)return
  clear();inspect(id);query('')
  if(append){select(new Set([...selected,id]));include(new Set([...extra,id]))}
  else{showAll(false);focus(id);select(new Set([id]));include(new Set());wire([])}
 }
 async function run(){
  clear();wait(true);panel('Values')
  try{
   const config=plan(graph,selected,wires,custom)
   const project=Object.fromEntries(Object.entries(files).filter(([p])=>p.startsWith(base)).map(([p,v])=>[p.slice(base.length),v]))
   const body={memory_id:workspace.space,memory_base:base,...encodeProject(project),parallel,...config,input:JSON.parse(input)}
   let started=false
   await streamTrace(body,event=>{
    if(!mounted.current)return
    if(event.kind==='done'){finish(event);if(!event.ok)panel('Log')}
    else if(event.kind==='summary')skip(event.omitted)
    else if(['call','return','error'].includes(event.kind)&&typeof event.path==='string'){
     record(old=>[...old,event])
     if(!started){started=true;play(!matchMedia('(prefers-reduced-motion: reduce)').matches)}
    }
   })
  }catch(e){finish({ok:false,log:e.message});panel('Log')}
  finally{wait(false)}
 }
 function step(i){play(false);seek(i);if(events[i])inspect(key(events[i]))}
 if(!initial)return <div className="shade"><div className="review">No Python definitions under this execution root.<button onClick={close}>Back</button></div></div>
 return <div className="traceView">
 <header className="traceHead"><button onClick={()=>close(snapshot())}><BackIcon/>Repository</button><b>Execution graph</b><Guide view={{screen:'Execution graph',mode:custom?'Wire branches':'Code calls',parallel,selected:selected.size,events:events.length}}/><button onClick={()=>saveGraph(snapshot())}><SaveIcon/>{linked?"Save to folder":"Browser snapshot"}</button>
 <button disabled={busy} onClick={()=>schedule(!parallel)}>{parallel?'Parallel':'Sequential'}</button>
 <button disabled={busy} className={!custom?'tab':''} onClick={()=>{clear();wireMode(false)}}>Code calls</button>
 <button disabled={busy} className={custom?'tab':''} onClick={()=>{clear();wireMode(true);include(new Set())}}>Wire branches</button>
 <small>{notice}</small><span>{busy?'Tracing…':result?result.ok?'Passed · '+result.ms+' ms':'Failed':'Ready'}</span>
 <button className="primary" disabled={busy||!selected.size} onClick={run}><StartIcon/>Run selected ({selected.size})</button></header>
 <nav><input type="search" aria-label="Find function" value={search} placeholder="Find function or module" disabled={busy} onChange={e=>query(e.target.value)}/>
 <select aria-label="Choose entry" disabled={busy} value="" onChange={e=>open(e.target.value,false)}><option value="">Choose entry</option>{choices.map(n=><option key={n.id} value={n.id}>{n.qual} · {n.path}</option>)}</select>
 <select aria-label="Add function" disabled={busy} value="" onChange={e=>open(e.target.value,true)}><option value="">+ Add function</option>{choices.map(n=><option key={n.id} value={n.id}>{n.qual} · {n.path}</option>)}</select>
 <button disabled={busy} onClick={()=>{clear();select(new Set(visible))}}>Select all</button>
 <button disabled={busy} onClick={()=>{clear();select(new Set());wire([]);include(new Set())}}>Clear selection</button>
 </nav>
 <div className="traceBody">
 <article><nav className="graphBar"><Waypoints/><strong>{graph.nodes.get(center)?.qual}</strong><span>{nodes.length} functions · {arcs.length} links</span>
 {!custom&&<button aria-pressed={overview} onClick={()=>showAll(!overview)}>{overview?'Focus':'Overview'}</button>}
 <button onClick={()=>move({})}>Arrange</button>
 <button className={follow?'tab':''} onClick={()=>track(!follow)}>Follow</button>
 <button onClick={()=>{track(false);flow.current?.fitView({padding:.14,duration:220})}} title="Fit view" aria-label="Fit view"><Maximize/></button></nav>
 {custom&&<nav><select aria-label="Wire from" value={origin} onChange={e=>from(e.target.value)}><option value="">From function</option>{[...selected].map(id=><option value={id} key={id}>{graph.nodes.get(id).qual}</option>)}</select>
 → <select aria-label="Wire to" disabled={busy||!selected.has(origin)} value="" onChange={e=>connect(origin,e.target.value)}><option value="">Connect to</option>{[...selected].filter(id=>id!==origin).map(id=><option value={id} key={id}>{graph.nodes.get(id).qual}</option>)}</select>
 <button disabled={busy} onClick={()=>{clear();wire([])}}>Clear wires</button></nav>}
 <div className="canvas"><Horizon/><Flow key={structure+custom} nodes={nodes} edges={edges} fitView fitViewOptions={{padding:.13,maxZoom:1.1}} minZoom={.08} nodesDraggable onNodesChange={changes=>move(prev=>dragPositions(prev,changes))} nodesConnectable={custom&&!busy} deleteKeyCode={null} onInit={v=>flow.current=v}
 onConnect={({source,target})=>connect(source,target)}
 onEdgeClick={(_,e)=>{if(custom&&!busy){clear();wire(wires.filter(w=>w.source!==e.source||w.target!==e.target))}}}
 onNodeClick={(_,n)=>{if(tab==='AI'){inspect(n.id);return}if(events.length){play(false);inspect(n.id);panel('Values')}else toggle(n.id)}}>
 <Background gap={24} color="#304154"/><Controls showInteractive={false}/></Flow></div>
 <footer>{custom?'Drag ports to connect. Click a wire to remove it. Branches share the input. Joins receive arguments in wire order.':'Dashed paths are possible calls. Solid paths were observed. Use Neighbors to expand a function.'}</footer></article>
 <article className="inspectPanel"><nav>{['Values','Source','Log','AI','Agents'].map(k=><button key={k} className={tab===k?'tab':''} onClick={()=>{if(k==='AI')play(false);panel(k)}}>{k==='AI'?<><Sparkles/>Ask AI</>:k}</button>)}</nav>
 <div className={'inspector'+(tab==='AI'?' askInspector':'')}>
 {tab==='Agents'?<Timeline events={workspace.session.events}/>:tab==='AI'&&symbol?<Assistant index={index} traceConfig={{base,selected,wires,custom,input,parallel}} workspace={workspace} key={symbol.id} symbol={symbol} graph={graph} files={files} custom={custom} wires={wires} shown={shown} apply={applyEdit}/>:tab==='Log'?<pre>{result?.log||'No output yet.'}</pre>:<>
 <div className="inspectName"><Braces/><b>{symbol?.qual||shown?.name}</b></div>
 <p>{symbol?.path||shown?.path} · L{symbol?.line||shown?.line}</p>
 {symbol&&<nav><button disabled={busy} onClick={()=>toggle(detail)}>{selected.has(detail)?'Deselect':'Select'}</button>
 <button disabled={busy} onClick={()=>source(symbol,snapshot())}>Edit source</button>
 {!custom&&<button disabled={busy} onClick={()=>{include(new Set([...extra,...symbol.prev,...symbol.next]))}}>Neighbors</button>}</nav>}
 {tab==='Source'&&symbol?<pre>{files[symbol.path].slice(symbol.from,symbol.to).split('\n').map((line,i)=><div key={i} className={shown?.lines?.includes(symbol.line+i)?'executed':''}>{symbol.line+i}  {line}</div>)}</pre>:<>
 {shown?<><p>Input · call #{shown.id} · {shown.worker} · {trace.calls.get(shown.id)?.at} ms</p><pre>{pretty(shown.args)}</pre>
 <p>{shown.kind==='error'?'Exception':'Output'} {shown.ms!==undefined?'· '+shown.ms+' ms':''}</p><pre>{shown.kind==='call'?'Awaiting return':pretty(shown.value)}</pre>
 {inner.length>0&&shown.kind!=='call'&&<details><summary>{inner.length} nested calls</summary>{inner.map(e=><details key={e.id}><summary>{e.name} · {e.ms} ms</summary><pre>{pretty({input:recording.find(c=>c.id===e.id)?.args,output:e.value,lines:e.lines})}</pre></details>)}</details>}
 {shown.lines&&<><p>Line order</p><pre>{shown.lines.join(' → ')}</pre><p>Local values</p><pre>{pretty(shown.locals)}</pre></>}</>:<><pre>{symbol?.signature}</pre>
 <p>{custom?'Add functions, then draw the execution path.':'Select one or more entry points. Selected callers invoke their own dependencies. Additional independent roots receive the same JSON input.'}</p>
 {symbol&&[...symbol.next].map(id=><button key={id} onClick={()=>{include(new Set([...extra,id]));inspect(id)}}>↳ {graph.nodes.get(id).qual}</button>)}</>}
 </>}</>}
 </div></article></div>
 <nav><strong>Input</strong><input aria-label="Trace JSON input" value={input} disabled={busy} onChange={e=>edit(e.target.value)}/>
 {omitted>0&&<small>{omitted} events or calls omitted</small>}
 <button disabled={busy} onClick={clear}>Reset trace</button></nav>
 <nav><button disabled={!cursor} onClick={()=>step(cursor-1)}>‹</button>
 <button disabled={!events.length} onClick={()=>{if(cursor===events.length-1){seek(0);play(true)}else play(!playing)}}>{playing?'Pause':cursor===events.length-1?'Replay':'Play'}</button>
 <button disabled={cursor>=events.length-1} onClick={()=>step(cursor+1)}>›</button>
 <input aria-label="Execution timeline" type="range" min={0} max={Math.max(0,events.length-1)} value={cursor} onChange={e=>step(+e.target.value)}/>
 <small>{events.length?cursor+1:0} / {events.length}</small><button disabled={!events.length} onClick={()=>step(events.length-1)}>End</button>
 <select aria-label="Playback speed" value={speed} onChange={e=>pace(+e.target.value)}><option value={950}>Slow</option><option value={420}>Normal</option><option value={90}>Fast</option><option value={22}>Rapid</option></select>
 <strong>{frame?frame.kind+' · '+frame.name:'No events'}</strong></nav>
 </div>
}
