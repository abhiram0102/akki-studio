import Paths from './Paths.jsx'
import React,{useMemo,useState} from 'react'
import {sourceFlow} from './sourceFlow.mjs'

function Step({record,files,visit,trail=[],edge,initial=false}){
 const [open,set]=useState(initial)
 const n=record.node,loop=trail.includes(record)
 const source=s=>files[s.path].slice(s.from,Math.min(s.from+420,s.to))+(s.to-s.from>420?'…':'')
 return <div className="flowStep">
 {edge&&<div className="callsite"><b>↓ {edge.label} · L{edge.site.line}</b><code>{source(edge.site)}</code></div>}
 <button aria-expanded={open&&!loop} onClick={()=>loop?visit(n,false):set(!open)}>{loop?'↻':open?'−':'+'} {n.qual||n.name} · {n.path}:{n.line}</button>
 {open&&!loop&&<div className="flowBody">
 <button onClick={()=>visit(n,false)}>Open source ↗</button>
 <code>{n.signature}</code>
 {record.incoming.length>0&&<details><summary>Called from · {record.incoming.length}</summary>{record.incoming.map(({caller,site},i)=><button key={i} onClick={()=>visit(site,false)}>{caller?.node.name||'Module'} · {site.path}:{site.line}</button>)}</details>}
 {record.calls.map((e,i)=><Step key={e.site.from+':'+i} record={e.callee} files={files} visit={visit} trail={[...trail,record]} edge={e}/>)}
 {record.unknown.length>0&&<details><summary>External or unresolved · {record.unknown.length}</summary>{record.unknown.map((c,i)=><button key={i} onClick={()=>visit(c,false)}>L{c.line} · {c.name}</button>)}</details>}
 {record.outputs.map((o,i)=><div key={i} className="outgoing">↑ L{o.line}<code>{source(o)}</code></div>)}
 </div>}
 </div>
}

export default function SourceFlow({files,index,visit,query,selected}){
 const graph=useMemo(()=>sourceFlow(files,index),[files,index])
 const [choice,choose]=useState('')
 const routes=graph.routes.filter(r=>r.caller)
 const selectedRecord=selected&&graph.byKey.get(selected.path+':'+selected.from)
 const hit=routes.find(r=>r.site.path+':'+r.site.from===choice)||routes[0]
 const search=query.trim().toLowerCase()
 const matches=[...graph.records.values()].filter(({node:n})=>!search||(n.path+' '+(n.qual||n.name)).toLowerCase().includes(search))
 const [count,more]=useState(40)
 const props={files,visit}
 return <div className="sourceFlow">
 <small>Static paths · {routes.length} HTTP matches · {graph.records.size} functions. Arguments and returns are source expressions. Branches may not run.</small>
 <Paths graph={graph} initial={selectedRecord||hit?.caller} visit={visit}/>
 {Object.values(index).some(n=>n.warning)&&<details><summary>Partial parsing</summary>{Object.values(index).filter(n=>n.warning).map(n=><div key={n.path}>{n.path} · {n.warning}</div>)}</details>}
 {selectedRecord&&!choice?<Step {...props} key={selected.path+selected.from} record={selectedRecord} initial/>:null}
 {!!routes.length&&<select aria-label="HTTP request path" value={selectedRecord&&!choice?'':hit.site.path+':'+hit.site.from} onChange={e=>choose(e.target.value)}>
 {selectedRecord&&<option value="">Selected function</option>}
 {routes.map(r=><option key={r.site.path+r.site.from} value={r.site.path+':'+r.site.from}>{r.label} · {r.site.path}:{r.site.line}</option>)}</select>}
 {hit&&(!selectedRecord||choice)&&<div key={hit.site.path+hit.site.from}>
 <Step {...props} record={hit.caller}/>
 <Step {...props} record={hit.callee} edge={hit} initial/>
 </div>}
 <details open={!!search}><summary>Browse functions · {matches.length}</summary>
 {matches.slice(0,count).map(r=><Step {...props} key={r.node.path+r.node.from} record={r}/>)}
 {matches.length>count&&<button onClick={()=>more(count+40)}>More functions</button>}</details>
 </div>
}
