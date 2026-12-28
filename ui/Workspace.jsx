import Guide from './Guide.jsx'
import React,{useEffect,useMemo,useRef,useState} from 'react'
import CM from '@uiw/react-codemirror'
import {oneDark} from '@codemirror/theme-one-dark'
import {python} from '@codemirror/lang-python'
import {javascript} from '@codemirror/lang-javascript'
import {ArrowLeft,RefreshCcw,FileCode2,GitFork,Search} from 'lucide-react'
import {decode,validate} from './repository.mjs'
import {isSource} from './workspaceGraph.mjs'
import './workspace.css'

async function fileHandle(root,path){
 const parts=validate(path).split('/'),last=parts.pop()
 for(const name of parts)root=await root.getDirectoryHandle(name)
 return root.getFileHandle(last)
}
async function read(source,id,path){
 let value
 if(source.root){
  const file=await (await fileHandle(source.root,path)).getFile()
  if(file.size>8388608)throw Error('Preview limited to 8 MiB. Open this asset in Full Studio.')
  value=await file.arrayBuffer()
 }else{
  const response=await fetch('/api/protected/folders/file',{method:'POST',headers:{'Content-Type':'application/json','X-Studio-Client':'1'},body:JSON.stringify({id,path})})
  if(!response.ok)throw Error('Preview unavailable. File protected, missing or larger than 8 MiB.')
  value=await response.arrayBuffer()
 }
 const text=decode(new Uint8Array(value))
 if(typeof text!=='string')throw Error('Binary asset · loaded only on request.')
 return text
}
function start(paths,id){
 let last
 try{last=localStorage.getItem('studio:last:'+id)}catch{}
 if(last&&paths.includes(last))return last
 return paths.find(p=>/^(?:main|index|app|server)\.(?:py|js|ts|tsx)$/.test(p))||
  paths.find(p=>/^(?:[^/]+\/){1,2}(?:main|index|app|server)\.(?:py|js|ts|tsx)$/.test(p))||
  paths.find(p=>/^readme\.md$/i.test(p))||paths.find(isSource)||paths[0]
}
const seconds=ms=>(ms/1000).toFixed(2)+'s'
export default function Workspace({source,close,full}){
 const [saving,setSaving]=useState(false)
 const [cycle,rebuild]=useState(0)
 const [listing,setListing]=useState({paths:[]}),[graph,setGraph]=useState(null)
 const [status,note]=useState('Scanning folders…'),[problem,fail]=useState('')
 const [doc,show]=useState(null),[query,search]=useState(''),[limit,more]=useState(80)
 const [ready,opened]=useState(''),[selection,select]=useState({}),[tab,view]=useState('links')
 const worker=useRef(),editor=useRef(),current=useRef(),modified=useRef(false)
 const {path,line}=selection
 const writable=!!source.root||source.writable&&isSource(path||'')
 const dirty=doc?.text!==doc?.saved
 modified.current=dirty
 function canLeave(){return !modified.current||confirm('Discard unsaved changes to the open file?')}
 function visit(p,n=1){
  if(saving)return
  if(p===path){jump(n);return}
  if(canLeave()){show(null);current.current=p;select({path:p,line:n})}
 }
 function launch(){
  if(!canLeave()||!listing.paths.length)return
  if(!source.root&&listing.paths.length>3000){
   const dir=path?.slice(0,path.lastIndexOf('/')+1)||''
   const scope=window.prompt('Full Studio opens a source snapshot. Choose a folder prefix or enter * for every source (up to 100,000 files and 512 MiB).',dir||'*')
   if(!scope)return
   if(scope!=='*'){
    const prefix=scope.replace(/\\/g,'/').replace(/\/+$/,'')+'/'
    const subset=listing.paths.filter(p=>p.startsWith(prefix))
    if(!subset.length){fail('No files under '+prefix);return}
    full(subset,path,prefix)
    return
   }
  }
  full(listing.paths,path)
 }
 function jump(n){
  const v=editor.current
  if(!v||!n||n>v.state.doc.lines)return
  v.dispatch({selection:{anchor:v.state.doc.line(n).from},scrollIntoView:true})
 }
 useEffect(()=>{
  const began=cycle?performance.now():source.began
  const w=new Worker('/workspaceWorker.js?v=3')
  worker.current=w
  let initial=true
  w.onerror=()=>fail('Workspace worker stopped. Reload Studio to restart it.')
  w.onmessage=({data:d})=>{
   if(d.type==='manifest'){
    setListing(d)
    const p=current.current
    if(p&&!d.paths.includes(p)&&modified.current)fail('This file was removed on disk. Your draft has been kept.')
    else if(!p||!d.paths.includes(p)){
     const next=start(d.paths,d.id)
     current.current=next
     show(null);select({path:next})
    }
   }
   if(d.type==='progress')note('Indexing '+d.done.toLocaleString()+' / '+d.total.toLocaleString())
   if(d.type==='error')note(d.message)
   if(d.type==='healthy')note(d.persistent?'Local graph saved':'Memory only · browser storage unavailable')
   if(d.type==='ready'){
    const elapsed=seconds(performance.now()-began)
    const reset=initial
    setGraph(old=>({...d,time:reset?elapsed:old?.time||elapsed}))
    initial=false
    note(d.persistent?'Local graph saved':'Memory only · browser storage unavailable')
    if(d.updated.includes(current.current)){
     if(modified.current)fail('Disk changed. Your draft is preserved. Reload to discard it or download a copy.')
     else select(prev=>({...prev,version:Date.now()}))
    }
   }
  }
  w.postMessage({type:'open',source:{...source,rebuild:cycle>0}})
  const refresh=()=>w.postMessage({type:'refresh'})
  const leave=e=>{if(modified.current){e.preventDefault();e.returnValue=''}}
  window.addEventListener('focus',refresh)
  window.addEventListener('beforeunload',leave)
  return ()=>{w.terminate();window.removeEventListener('focus',refresh);window.removeEventListener('beforeunload',leave)}
 },[source,cycle])
 useEffect(()=>{
  if(!path)return
  worker.current.postMessage({type:'selected',path})
  let cancelled=false
  fail('')
  read(source,listing.id,path).then(text=>{
   if(cancelled)return
   if(modified.current){fail('Disk changed while editing. Your draft has been kept.');return}
   show({path,text,saved:text})
   try{localStorage.setItem('studio:last:'+listing.id,path)}catch{}
  }).catch(e=>{if(!cancelled){fail(e.message);if(!modified.current)show(null)}})
  return ()=>{cancelled=true}
 },[selection,listing.id,source])
 async function save(){
  if(saving)return
  setSaving(true)
  try{
   if(source.root){
    const handle=await fileHandle(source.root,path)
    if(await handle.requestPermission({mode:'readwrite'})!=='granted')throw Error('Write permission required.')
    if(await read(source,listing.id,path)!==doc.saved)throw Error('Disk conflict. Download your draft before reloading.')
    const writer=await handle.createWritable()
    try{await writer.write(doc.text);await writer.close()}catch(e){await writer.abort().catch(()=>{});throw e}
   }else{
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(doc.saved))
    const before=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
    const res=await fetch('/api/protected/folders/save',{method:'POST',headers:{'Content-Type':'application/json','X-Studio-Client':'1'},
     body:JSON.stringify({id:source.id,path,before,text:doc.text})})
    if(!res.ok)throw Error((await res.json()).detail||'Save failed.')
   }
   show(old=>old?.path===path?{...old,saved:doc.text}:old)
   fail('')
   worker.current.postMessage({type:'refresh'})
  }catch(e){fail(e.message)}finally{setSaving(false)}
 }
 useEffect(()=>{
  function saveKey(event){
   if(!writable||!(event.ctrlKey||event.metaKey)||event.key.toLowerCase()!=='s')return
   event.preventDefault()
   if(dirty&&!saving)save()
  }
  window.addEventListener('keydown',saveKey)
  return ()=>window.removeEventListener('keydown',saveKey)
 })
 const lookup=useMemo(()=>{
  const links=new Map(),symbols=new Map(),incoming=new Map()
  for(const [p,edges,names] of graph?.graph||[]){
   links.set(p,edges);symbols.set(p,names)
   for(const [target,at] of edges){
    if(!incoming.has(target))incoming.set(target,[])
    incoming.get(target).push([p,at])
   }
  }
  return {links,symbols,incoming}
 },[graph])
 const [excluded,onlyExcluded]=useState(false)
 const results=useMemo(()=>{
  const q=query.trim().toLowerCase()
  const paths=excluded?(graph?.excluded||[]).map(([p])=>p):listing.paths
  if(!q)return paths
  return paths.filter(p=>p.toLowerCase().includes(q)||lookup.symbols.get(p)?.some(([s])=>s.toLowerCase().includes(q)))
 },[listing,query,lookup,excluded,graph])
 const extensions=useMemo(()=>path?.endsWith('.py')?[python()]:path&&isSource(path)?[javascript({typescript:/tsx?$/.test(path),jsx:path.endsWith('x')})]:[],[path])
 const links=lookup.links.get(path)||[],incoming=lookup.incoming.get(path)||[]
 const [edgeLimit,expand]=useState(30)
 const group=(label,items,local=false)=><section><h3>{label} · {items.length}</h3>
  {items.slice(0,edgeLimit).map(([p,n],i)=><button key={i} title={p} onClick={()=>local?jump(n):visit(p,label==='Imported by'?n:1)}>{p}<small>L{n}</small></button>)}
  {items.length>edgeLimit&&<button onClick={()=>expand(edgeLimit+50)}>Show more</button>}</section>
 return <main className="fastWorkspace">
  <header><Guide view={{screen:'Local folder workspace',tab,files:listing.paths.length}}/><button aria-label="Close workspace"  onClick={()=>canLeave()&&close()}><ArrowLeft size={16}/> Studio</button>
   <strong>{listing.name||'Workspace'}</strong>
   <span>{listing.paths.length.toLocaleString()} files</span>
   {ready&&<span>Editor {ready}</span>}
   {graph&&<span>Graph {graph.time} · {graph.edges.toLocaleString()} links</span>}
   <button title="Check disk for changes" onClick={()=>worker.current.postMessage({type:'refresh'})}><RefreshCcw size={14}/> Refresh</button>
   {graph&&<button onClick={()=>{note('Rebuilding local index…');setGraph(null);rebuild(n=>n+1)}}>Rebuild</button>}
   {full&&<button className="accent" disabled={!listing.paths.length} onClick={launch}>Full Studio →</button>}
  </header>
  <div className="wsGrid"><aside>
   <label><Search size={16}/><input type="search" placeholder="Files and symbols" value={query} onChange={e=>{search(e.target.value);more(80)}}/></label>
   {(excluded||graph?.excluded?.length>0)&&<button onClick={()=>onlyExcluded(!excluded)}>{excluded?"Show all files":"Inspect index exclusions · "+graph.excluded.length}</button>}
   <h3>Files · {results.length.toLocaleString()}</h3>
   {results.slice(0,limit).map(p=><button key={p} title={p} aria-pressed={path===p} onClick={()=>visit(p)}>{p}</button>)}
   {results.length>limit&&<button onClick={()=>more(limit+100)}>Show more</button>}
  </aside>
  <article>
   <nav><FileCode2 size={16}/><strong title={path}>{path||'Select a file'}{dirty?' *':''}</strong>
    {doc&&writable&&<button disabled={!dirty||saving} onClick={save}>Save</button>}
    {doc&&dirty&&<button onClick={()=>{
     const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([doc.text]))
     a.download=path.split('/').pop();a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
    }}>Download</button>}
    {path&&<button onClick={()=>{if(canLeave()){show(null);modified.current=false;select({path})}}}>Reload</button>}
   </nav>
   {problem&&<p role="alert">{problem}</p>}
   {doc?.path===path&&doc?<CM key={path} height="100%" theme={oneDark} extensions={extensions}
    value={doc.text} editable={!!writable&&!saving}
    onCreateEditor={v=>{editor.current=v;jump(line);opened(prev=>prev||seconds(performance.now()-source.began))}}
    onChange={(text,update)=>{
     if(!writable||!update.docChanged||text===doc.text.replaceAll('\r\n','\n'))return
     show(prev=>({...prev,text:prev.saved.includes('\r\n')?text.replaceAll('\n','\r\n'):text}))
    }}/>:!problem&&<p>{path?'Loading source…':status}</p>}
  </article>
  <aside><nav><button aria-pressed={tab==='links'} onClick={()=>view('links')}><GitFork size={16}/> Graph</button>
   <button aria-pressed={tab==='symbols'} onClick={()=>view('symbols')}>Symbols</button></nav>
   {tab==='links'?<>
    {group('Imported by',incoming)}
    <div className="wsFocus">{path||'Workspace'}</div>
    {group('Imports',links)}
    <p>Static import candidates. Line numbers refer to the importing file.</p>
   </>:group('Definitions',lookup.symbols.get(path)||[],true)}
  </aside></div>
  <footer role="status"><span>{status}</span>{graph&&<span>{graph.watch} · {graph.parsed} parsed · {graph.git} from Git · {graph.reused} reused · {graph.skipped} oversized · {graph.failed} unreadable</span>}
  <span>{writable?'Linked folder · editable':'Read only'}</span></footer>
 </main>
}
