import Benchmark from './Benchmark.jsx'
import React,{useEffect,useRef,useState} from 'react'
import {api} from './api.mjs'
import {fingerprint,project,streamRun} from './harnessStream.mjs'

export default function RepairPanel({workspace,files,graph,index,symbol,traceConfig}){
 const [mode,setMode]=useState('debug_and_patch'),[task,setTask]=useState('')
 const [busy,wait]=useState(false),[error,fail]=useState(''),[log,record]=useState([])
 const picked=workspace.session.repairCapture
 const [capture,select]=useState(picked?.id||''),[rows,update]=useState(picked?[picked]:[]),[run,setRun]=useState(null)
 const [timeline,replay]=useState([]),[cursor,seek]=useState(0),[result,show]=useState(null)
 const ctrl=useRef(),initial=useRef(),root=useRef(''),latest=useRef(files)
 latest.current=files
 useEffect(()=>()=>ctrl.current?.abort(),[files])
 useEffect(()=>{
  if(!globalThis.BroadcastChannel)return
  if(picked){select(picked.id);update([picked])}
  const channel=new BroadcastChannel('akki-studio-requests-v1')
  channel.onmessage=({data})=>{
   if(data?.route?.includes('/protected/assistant')||typeof data?.method!=='string')return
   update(old=>[data,...old.filter(r=>r.id!==data.id)].slice(0,12))
  }
  return ()=>channel.close()
 },[picked])
 async function history(id){
  if(!id)throw Error('No run in this tab.')
  const list=await api('assistant/'+id+'/history','GET')
  if(!initial.current||initial.current!==files){
   const stored=JSON.parse(sessionStorage.getItem('studio.repairRoot.'+id)||'null')
   if(stored&&stored.hash===await fingerprint(files,stored.base)){
    initial.current=files
    root.current=stored.base
   }
  }
  replay(list);seek(list.length-1);show(list.at(-1));setRun(id)
 }
 async function launch(approved){
  const controller=new AbortController()
  ctrl.current=controller;wait(true);fail('')
  let id=run
  try{
   let endpoint='stream',body,hash
   if(approved===undefined){
    initial.current=files;root.current=mode==='explain'?'':traceConfig?.base||''
    hash=await fingerprint(files,root.current)
    const row=rows.find(r=>r.id===capture)
    const evidence=row?{method:row.method,status:row.status,route:row.route,handler:row.handler,caller:row.caller,
     frames:(row.report?.events||[]).map(({file,name,line,kind})=>({file,name,line,kind}))}:null
    body={...project(files,index,graph,symbol,mode==='explain'?null:traceConfig),
     memory_id:workspace.space,memory_base:root.current,task_prompt:task,repo_id:symbol.path.slice(-200),mode,capture:evidence}
    record([]);show(null);replay([]);setRun(null);seek(0)
   }else{
    if(approved&&initial.current!==files)throw Error('The project changed. Run verification again.')
    replay([]);seek(0)
    endpoint=id+'/resume'
    body={approved,checkpoint:result.checkpoint}
   }
   await streamRun(endpoint,body,controller.signal,(kind,data)=>{
    if(kind==='run'){
     id=data.run_id;setRun(id)
     if(hash)workspace.setSession(s=>({...s,recalled:data.recalled}))
     sessionStorage.setItem('studio.lastRepair',id)
     if(hash)sessionStorage.setItem('studio.repairRoot.'+id,JSON.stringify({hash,base:root.current}))
    }
    if(kind==='node_start')record(old=>[...old,data.node.replaceAll('_',' ')])
    if(kind==='subgraph_packed')record(old=>[...old,data.paths.length+' files · '+data.byte_bound+' source bytes'])
    if(kind==='verify_result')record(old=>[...old,data.tests_run+' cases · '+data.tests_failed+' failures'])
    if(kind==='done'||kind==='approval_required'){
     show(data)
     if(data.changes&&approved===true&&initial.current===latest.current)
      workspace.applyBatch(Object.fromEntries(Object.entries(data.changes).map(([p,v])=>[root.current+p,v])))
    }
   })
   if(!approved)await history(id)
  }catch(e){fail(controller.signal.aborted?'Stream stopped.':e.message)}
  finally{wait(false)}
 }
 const view=timeline[cursor]||result
 return <div className="agentBody">
  <Benchmark/>
  <label>Backend task <select disabled={busy} value={mode} onChange={e=>setMode(e.target.value)}>
   <option value="debug_and_patch">Repair with approval</option>
   <option value="explain">Explain flow · read only</option>
   <option value="eval">Evaluate · sandbox only</option>
  </select></label>
  <p>Eligible text files go to the local API. Your model receives selected excerpts and logs. Local SQLite checkpoints keep excerpts, patches and results until deleted.</p>
  {mode!=='explain'&&<small>Requires a failing test or trace and a test suite. {traceConfig?'Replays selected functions with the current input.':'Open the execution graph to include a trace.'}</small>}
  <label>Request evidence <select value={capture} onChange={e=>select(e.target.value)}>
   <option value="">None</option>
   {rows.map(r=><option key={r.id} value={r.id}>{r.method} {r.route||r.caller} · {r.status}</option>)}
  </select></label>
  <textarea aria-label="Repair request" maxLength={6000} value={task} onChange={e=>setTask(e.target.value)} placeholder="Describe expected behavior and the failure…"/>
  {busy?<button onClick={()=>ctrl.current.abort()}>Stop</button>:<button className="primary" disabled={!task.trim()||result?.pending} onClick={()=>launch()}>Run {mode==='explain'?'explanation':'sandbox checks'}</button>}
  <ol aria-live="polite">{log.map((line,i)=><li key={i}>{line}</li>)}</ol>
  {error&&<p role="alert">{error}</p>}
  {!busy&&<button onClick={()=>history(run||sessionStorage.getItem('studio.lastRepair')).catch(e=>fail(e.message))}>Replay latest checkpoints</button>}
  {!!timeline.length&&<label>Checkpoint {cursor+1} / {timeline.length}
   <input type="range" min="0" max={timeline.length-1} value={cursor} onChange={e=>seek(Number(e.target.value))}/>
   <small>{view.next?.join(', ')||view.status} · retry {view.retry||0}</small>
  </label>}
  {view&&<>
   <strong>{view.pending?'Awaiting approval':view.status} · {view.model}</strong>
   <RepairMetrics view={view}/>
   {view.selected?.length>0&&<pre>{view.selected.join('\n')}</pre>}
   {view.answer&&<pre>{view.answer}</pre>}
   {view.plan&&<pre>{view.plan}</pre>}
   {view.diff&&<pre>{view.diff}</pre>}
   {view.verification&&<pre>{JSON.stringify(view.verification,null,2)}</pre>}
   {view.report&&<pre>{JSON.stringify(view.report,null,2)}</pre>}
  </>}
  {result?.pending&&!busy&&view===result&&<>
   {initial.current!==files&&<p>Reopen the original unchanged project to approve this diff.</p>}
   <button className="primary" disabled={initial.current!==files} onClick={()=>launch(true)}>Approve and apply to draft</button>
   <button onClick={()=>launch(false)}>Reject</button>
  </>}
  {run&&!busy&&<a href={`?repair=${run}`} target="_blank" rel="noreferrer">View local repair report</a>}
  {run&&!busy&&<button onClick={async()=>{
   try{await api('assistant/'+run,'DELETE');sessionStorage.removeItem('studio.lastRepair');sessionStorage.removeItem('studio.repairRoot.'+run);show(null);replay([]);setRun(null);record([])}
   catch(e){fail(e.message)}
  }}>Delete local checkpoints</button>}
 </div>
}
function RepairMetrics({view}){
 const v=view.verification,d=v?.baseline_diff,calls=view.calls||[]
 const measured=calls.length>0&&calls.every(c=>Number.isInteger(c.prompt_tokens)&&Number.isInteger(c.completion_tokens))
 const tokens=measured?calls.reduce((sum,c)=>sum+c.prompt_tokens+c.completion_tokens,0):null
 return <section className="repairMetrics">
  {v&&<p><b>{v.passed?'Verified':'Verification failed'}</b> · {v.tests_run} tests · {d?.failed_before} → {v.tests_failed} failures</p>}
  {calls.length>0&&<p>{calls.length} model {calls.length===1?'call':'calls'} · {measured?tokens.toLocaleString()+' tokens':'usage unavailable'}</p>}
  {d?.resolved?.map(id=><div key={id}>Passed · {id}</div>)}
  {d?.unresolved?.map(id=><div key={id}>Failed · {id}</div>)}
  {d?.threshold_trials?.length>0&&<p>{d.threshold_trials.length} local threshold {d.threshold_trials.length===1?'check':'checks'}</p>}
 </section>
}

export function RepairReport({id}){
 const [view,setView]=useState(null),[error,setError]=useState('')
 useEffect(()=>{
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)){
   setError('Invalid run identifier.');return
  }
  api('assistant/'+id+'/history','GET').then(rows=>setView(rows.at(-1))).catch(e=>setError(e.message))
 },[id])
 return <div className="repairReport"><main>
  <a href="./">← Studio</a>
  <h1>Repair report</h1>
  {error?<p role="alert">{error}</p>:!view?<p>Loading checkpoints…</p>:<>
   <p>{view.model} · {view.pending?'Awaiting approval in the original workspace':view.status}</p>
   <RepairMetrics view={view}/>
   {view.plan&&<><h2>Repair plan</h2><pre>{view.plan}</pre></>}
   {view.diff&&<><h2>Proposed changes</h2><pre>{view.diff.split('\n').map((line,i)=><span key={i} className={line.startsWith('+')?'added':line.startsWith('-')?'removed':''}>{line+'\n'}</span>)}</pre></>}
   {view.verification&&<details><summary>Worker output</summary><pre>{view.verification.stderr_tail}</pre></details>}
   {view.report?.reason&&<p>{view.report.reason}</p>}
  </>}
 </main></div>
}
