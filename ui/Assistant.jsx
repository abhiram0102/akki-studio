import Guide from './Guide.jsx'
import ProjectMemory from './ProjectMemory.jsx'
import React from 'react'
import {api} from './api.mjs'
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
  <div className="chatActions"><Guide embedded workspace={workspace} view={{screen:workspace.view||'Code assistant',mode:session.mode,language:symbol.path.split('.').pop(),files:Object.keys(files).length}}/>
 {session.mode==='Ask'&&<button onClick={()=>setSession(s=>({...s,turns:[],chatId:null,goal:'',result:null,events:[]}))}>New chat</button>}</div>
 <div className="modeSwitch"  role="group" aria-label="Assistant mode">
   {['Ask','Plan','Build','Repair'].map(mode=><button key={mode} aria-pressed={mode===session.mode} onClick={()=>setSession(s=>({...s,mode}))}>{mode}</button>)}
  </div>
  <ProjectMemory key={workspace.space} workspace={workspace}/>
  <AgentPanel key={workspace.space} {...props}/>
 </>
}
