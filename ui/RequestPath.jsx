import {runtimeSteps,eventTarget} from './runtime.mjs'
import React,{useMemo,useState,useEffect} from 'react'
import {connections} from './connections.mjs'
import {entryPath} from './projectRelations.mjs'
import {flatten} from './repository.mjs'

export function RequestPath({row,files,index,visit}){
 const [selected,pick]=useState('')
 const rows=useMemo(()=>connections(files,index),[files,index])
 const options=rows.filter(r=>r.type==='route match'&&r.detail===row.method+' '+row.route)
 const match=options.find(r=>r.from+':'+r.node.line===selected)||options.find(r=>/(^|\/)src\//.test(r.from))||options[0]
 const chain=match?entryPath(rows,match.from):[]
 const [all,showAll]=useState(false)
 const symbols=useMemo(()=>{
  const cache=new Map()
  return file=>{
   if(!cache.has(file))cache.set(file,flatten(file).filter(n=>n.kind==='function'))
   return cache.get(file)
  }
 },[index])
 const events=row.report?.events||[]
 const steps=useMemo(()=>runtimeSteps(row),[row])
 const [cursor,seek]=useState(0),[playing,play]=useState(false)
 const pos=Math.min(cursor,steps.length-1),step=steps[pos]
 useEffect(()=>{
  if(!playing)return
  if(pos>=steps.length-1){play(false);return}
  const timer=setTimeout(()=>seek(pos+1),750)
  return()=>clearTimeout(timer)
 },[playing,pos,steps.length])
 function locate(e){
  const possible=Object.keys(index).filter(p=>p===e.file||p.endsWith('/'+e.file))
  const qualified=possible.filter(p=>('/'+p).endsWith('/'+e.module.replaceAll('.','/')+'.py'))
  const file=index[qualified.length===1?qualified[0]:possible.length===1?possible[0]:'']
  return file&&(eventTarget(symbols(file),e)||file)
 }
 const target=step.event&&locate(step.event)
 const event=row.report?.events?.find(e=>e.kind==='call'&&e.module+'.'+e.name===row.handler)
 const paths=event?Object.keys(index).filter(p=>p===event.file||p.endsWith('/'+event.file)):[]
 const exact=paths.filter(p=>('/'+p).endsWith('/'+event.module.replaceAll('.','/')+'.py'))
 const root=index[exact.length===1?exact[0]:paths.length===1?paths[0]:'']
 const fn=root&&symbols(root).find(n=>n.name===event.name&&n.kind==='function')
 const raw=match?files[match.from].slice(match.node.from,match.node.to):''
 const body=raw.match(/body\s*:\s*JSON\.stringify\(\s*\{([^{}]{1,300})\}/)?.[1]
 const fields=body?.split(',').map(p=>p.trim().split(':')[0]).filter(p=>/^[a-zA-Z_$][\w$]*$/.test(p))
 return <div className="pathSteps">
 <section className="runtimeReplay">
 <div><button onClick={()=>{if(pos===steps.length-1)seek(0);play(!playing)}}>{playing?'Pause':'Replay request'}</button>
 <span>{pos+1} / {steps.length} · recorded stages</span>
 {target&&<button onClick={()=>visit(target)}>Open source</button>}</div>
 <input type="range" aria-label="Request stage" min="0" max={steps.length-1} value={pos} onChange={e=>{play(false);seek(Number(e.target.value))}}/>
 <b>{step.title}</b><small>{step.detail}</small>
 </section>
 <strong>Browser · {row.caller}</strong>
 <small>Static source candidates · {options.length} · verify against the running build</small>
 {options.length>0&&<select aria-label="Source candidate" value={match.from+':'+match.node.line} onChange={e=>pick(e.target.value)}>
 {options.map((r,i)=><option key={i}>{r.from}:{r.node.line}</option>)}</select>}
 {chain.map((r,i)=><button key={i} onClick={()=>visit(r.node)}>{r.from}:{r.node.line} → {r.type} · {r.to}</button>)}
 {match&&<button onClick={()=>visit(match.node)}>{match.from}:{match.node.line} → {match.detail}{fields?.length?' · JSON keys '+fields.join(', '):''}</button>}
 <strong>Observed · {row.method} {row.route||'uncorrelated'} → HTTP {row.status}</strong>
 {row.handler&&<button disabled={!match&&!fn} onClick={()=>visit(fn||match.dest)}>{row.handler} · {event?'entered · '+event.info:'matched endpoint · entry unconfirmed'}</button>}
  {row.report&&<button onClick={()=>showAll(!all)}>{all?'Summary':'All '+events.length+' events'} · {row.report.size} bytes · {row.report.elapsed??'…'} ms</button>}
 {(all?events:events.filter(e=>['call','return'].includes(e.kind)&&e.name!=='send_with_headers')).map((e,i)=>{
 const target=locate(e)
 return <button key={i} disabled={!target} onClick={()=>visit(target)}>{e.ms} ms · {e.kind} · {e.file}:{e.line} · {e.name} {e.info}</button>
 })}
 {row.report&&<strong>{row.report.done?row.report.complete?'Complete':'Interrupted':'Streaming'} · {row.report.size} bytes · {row.report.chunks} chunks · {row.report.elapsed??'…'} ms {row.report.limited?' · truncated':''}</strong>}
 </div>
}