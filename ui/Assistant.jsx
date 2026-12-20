import Landscape from './Landscape.jsx'
import {Sparkles, ArrowUp, ScanSearch, GitFork, TestTube2, SlidersHorizontal, PenLine, Square, ArrowUpRight} from 'lucide-react'
import {answerQuestion} from './askGraph.mjs'
import {graphPacket} from './graphContext.mjs'
import React,{useState,useRef} from 'react'
import {api,askModel} from './api.mjs'
import {createPatch} from 'diff'

import {eligible} from './harness.mjs'
import {AgentPanel} from './AgentPanel.jsx'

export default function Assistant(props){
 const {workspace,files,symbol}=props
 const {session,setSession}=workspace
 React.useEffect(()=>{
  const ctrl=new AbortController()
  api('model-limits','GET',undefined,ctrl.signal).then(limits=>{
   if(!ctrl.signal.aborted)setSession(s=>({...s,contextLimit:limits.characters,outputLimit:limits.output_tokens}))
  }).catch(()=>{}) // Older Studio servers use the conservative default.
  return ()=>ctrl.abort()
 },[])
 return <>
  <div className="modeSwitch" role="group" aria-label="Assistant mode">
   {['Ask','Plan','Build','Repair'].map(mode=><button key={mode} aria-pressed={mode===session.mode} onClick={()=>setSession(s=>({...s,mode}))}>{mode}</button>)}
  </div>
  {session.mode==='Repair'?<AgentPanel {...props} focus={symbol.id}/>:session.mode==='Ask'?<Question {...props}/>:session.run&&session.run.mode!==session.mode?
    <div className="agentBody"><p>A {session.run.mode} checkpoint is open. Return to it to continue or reset.</p>
    <button onClick={()=>setSession({...session,mode:session.run.mode})}>Return to {session.run.mode}</button></div>:
    <AgentPanel key={session.mode} workspace={workspace} files={files} focus={symbol.id}/>}
 </>
}

function Question({workspace,symbol,graph,files,wires,custom,shown,apply,fileMode=false}){
 const [question,ask]=useState(''),[answer,reply]=useState(''),[busy,wait]=useState(false)
 const [patch,stage]=useState(null),[history,log]=useState([]),[values,share]=useState(false)
 const [provider,identify]=useState("")
 const abort=useRef()
 const turns=workspace.session.turns||[]
 const prior=turns.filter(t=>t.focus===symbol.id).slice(-100)
 React.useEffect(()=>()=>{
  abort.current?.abort()
 },[files])
 const usage=count=>log(old=>[...old,count+' input tokens reported by provider'])
 const text=n=>files[n.path].slice(n.from,n.to)
 const capacity=workspace.session.contextLimit||23500
 const [budget,setBudget]=useState(8000)
 const options={wires:custom?wires:[],budget,capacity}
 const preview=React.useMemo(()=>{
  if(fileMode){
   const raw=files[symbol.path]
   if(!eligible(symbol.path,raw))return null
   return {nodes:[],sources:[{path:symbol.path,excerpt:raw.length<=budget?raw:raw.slice(0,Math.floor(budget*.65))+'\n… omitted …\n'+raw.slice(-Math.floor(budget*.34))}]}
  }
  try{return graphPacket(graph,files,symbol.id,question,options)}
  catch{return null}
 },[graph,files,symbol.id,question,custom,wires,budget])
 async function request(edit){
  const controller=new AbortController();abort.current=controller
  wait(true);reply('');stage(null);log([])
  try{
   if(!preview?.sources.length)throw Error('No eligible function source')
   const context='Selected function: '+symbol.id+'\nRequest: '+question+'\nCode:\n'+text(symbol)
   if(edit){
    if(context.length>capacity-200)throw Error('Function exceeds edit limit. Select a smaller function.')
    const result=await askModel('Return only a complete replacement Python function, no prose or markdown. Keep the signature.\n'+context,controller.signal,usage,identify)
    const replacement=result.replace(/^`{3}(python|py)?\s*|\s*`{3}$/g,'').trimEnd()
    if(!/^(async )?def /.test(replacement.trimStart()))throw Error('Model returned no function. Nothing applied.')
    const original=files[symbol.path]
    const updated=original.slice(0,symbol.from)+replacement+original.slice(symbol.to)
    stage({original,updated,diff:createPatch(symbol.path,original,updated)})
   }else{
    const result=await answerQuestion({preview,question,graph,files,symbol,options,trace:values&&shown,signal:controller.signal,
     model:goal=>askModel(goal,controller.signal,usage,identify),log:line=>log(old=>[...old,line]),
     history:prior})
    reply(result)
    workspace.setSession(s=>({...s,turns:[...(s.turns||[]),{focus:symbol.id,question,answer:result}].slice(-100)}))
   }
  }catch(e){reply(e.message)}finally{wait(false)}
 }
 const suggestions=[
  [ScanSearch,'Explain this code','Explain '+symbol.qual+' with concrete inputs, outputs and edge cases.'],
  [GitFork,'Trace the data flow','Trace where the data comes from and where it goes. Cite the code and flag uncertain links.'],
  [TestTube2,'Find missing tests','Which important cases should I test here? Show the expected results.']
 ]
 return <div className="assistantTools">
  <div className="askScene"><Landscape/><h2>Ask <em>Studio</em></h2><p>{fileMode?'File excerpt':preview?.nodes.length+' connected symbols'} · {symbol.qual}</p></div>
  <details className="contextBox">
   <summary><SlidersHorizontal/>Context &amp; sources <span>{preview?JSON.stringify(preview).length.toLocaleString():'0'} chars</span></summary>
   <p>{fileMode?'Shares the file or its beginning and end. Choose a function for call graph context.':'Questions follow up to three call hops. Edits send the complete function.'}</p>
   <label>Budget · {budget} characters<input type="range" min="1000" max={capacity-8000} step="200" value={budget} disabled={busy} onChange={e=>setBudget(Number(e.target.value))}/></label>
   {preview&&<pre>{JSON.stringify(preview,null,2)}</pre>}
   {shown&&<label><input type="checkbox" checked={values} onChange={e=>share(e.target.checked)}/> Include captured values</label>}
  </details>
  {!preview&&<p>This source is unavailable for sharing.</p>}
  {!answer&&!patch&&!busy&&<div className="suggestions">{suggestions.map(([Icon,label,q])=><button key={label} onClick={()=>ask(q)}><Icon/>{label}<ArrowUpRight/></button>)}</div>}
  {!!prior.length&&<details className="contextBox"><summary>Recent questions · {prior.length}</summary>
   {prior.map((t,i)=><div key={i}><b>{t.question}</b><pre>{t.answer}</pre></div>)}
   <button onClick={()=>workspace.setSession(s=>({...s,turns:[]}))}>Clear question history</button></details>}
  {provider&&<small>Response from {provider}</small>}
  {history.map((v,i)=><small key={i}>{v}</small>)}
  {busy&&<p role="status">Waiting for the configured model…</p>}
  {answer&&<pre className="aiAnswer" aria-live="polite">{answer}</pre>}
  {patch&&<><pre>{patch.diff}</pre><nav><button onClick={()=>stage(null)}>Discard</button><button disabled={patch.original!==files[symbol.path]} onClick={()=>apply(symbol.path,patch.updated)}>Apply to draft</button></nav></>}
  <div className="askCompose">
   <textarea maxLength={Math.max(1500,capacity-JSON.stringify(preview).length-2500)} disabled={busy} placeholder="Ask about your code…" aria-label="Graph question" value={question} onChange={e=>ask(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&preview&&question.trim()){e.preventDefault();request(false)}}}/>
   <div>{busy?<button onClick={()=>abort.current.abort()}><Square/>Cancel</button>:<>
    {!fileMode&&<button disabled={!preview||!question.trim()} onClick={()=>request(true)}><PenLine/>Propose edit</button>}
    <button className="primary" disabled={!preview||!question.trim()} onClick={()=>request(false)}>Ask AI<ArrowUp/></button>
   </>}</div>
  </div>
 </div>
}
