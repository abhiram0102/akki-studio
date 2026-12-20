import React,{useState,useMemo} from 'react'
import {callIndex} from './trace.mjs'
import Assistant from './Assistant.jsx'
import {X, Sparkles, Braces, FileCode2} from 'lucide-react'

export function RepoAssistant({workspace,files,index,path,fn,close,apply}){
 const graph=useMemo(()=>callIndex(index),[index])
 const [chosen,choose]=useState(fn?.qual||'')
 const available=[...graph.nodes.values()].filter(n=>n.path===path)
 const symbol=graph.nodes.get(path+':'+chosen)
 const file={path,qual:path.split('/').at(-1),from:0,to:files[path].length,id:path}
 return <article className="repoAssistant">
  <nav><Sparkles/>Ask AI<span/><button aria-label="Close Ask AI" onClick={close}><X/></button></nav>
  <div className="assistantScroll">
  {typeof files[path]==='string'?<>
   <label className="scopeChoice">{symbol?<Braces/>:<FileCode2/>}<select aria-label="Assistant focus" value={symbol?.qual||''} onChange={e=>choose(e.target.value)}>
    <option value="">File · {file.qual}</option>
    {available.map(n=><option key={n.id} value={n.qual}>{n.qual} · L{n.line}</option>)}
   </select></label>
   <Assistant index={index} workspace={workspace} key={symbol?.id||path} symbol={symbol||file} files={files} graph={graph} fileMode={!symbol} apply={apply}/>
  </>:<p>Choose a source file to ask about its code.</p>}
  </div>
 </article>
}
