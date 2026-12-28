import Workspace from './Workspace.jsx'
import {newSpace,folderSpace} from './projectIdentity.mjs'
import {studioSources} from './studioSources.mjs'
import {openLocal,include,readGraph,persist,parseGraph,graphPath} from './localFolder.mjs'
import {persistentMemory} from './team.mjs'
import {javascript} from '@codemirror/lang-javascript'
import {RepoAssistant} from './RepoAssistant.jsx'
import {Sparkles,WrapText,PanelLeftClose,PanelLeftOpen,Trash2,RefreshCcw,Braces} from 'lucide-react'
import {EditorView} from '@codemirror/view'
import {HighlightStyle,syntaxHighlighting} from '@codemirror/language'
import {tags} from '@lezer/highlight'
import Welcome,{Signature} from './Welcome.jsx'
import {FolderOpen,Maximize2,Minimize2,Undo2,Download,Save,Network,Activity,Boxes,Files,Workflow,Package,Terminal,Play,FlaskConical,Plus,Upload,ChevronDown,ChevronUp,FileCode2} from 'lucide-react'
import {Requests,useShelf} from './Session.jsx'
import TraceView from './TraceView.jsx'
import SourceFlow from './SourceFlow.jsx'
import DependencyMap from './DependencyMap.jsx'
import React,{useState,useMemo,useRef,useEffect} from 'react'
import CM from '@uiw/react-codemirror'
import {python} from '@codemirror/lang-python'
import {oneDark} from '@codemirror/theme-one-dark'
import {createPatch} from 'diff'
import {api,askModel} from './api.mjs'
import {indexBatches,analyze,dependencies,flatten,pack,readRepo,startFile,sourceEntry,raw,decode,encodeProject,validate,moduleName,renamePlan} from './repository.mjs'
import './repository.css'

const palette=syntaxHighlighting(HighlightStyle.define([
 {tag:[tags.keyword,tags.modifier],color:'#d6afff'},
 {tag:[tags.function(tags.variableName),tags.function(tags.propertyName)],color:'#87dcff'},
 {tag:[tags.string,tags.regexp],color:'#94dfc7'},
 {tag:[tags.number,tags.bool,tags.className,tags.typeName],color:'#ffd294'},
 {tag:[tags.comment],color:'#8a9cb4',fontStyle:'italic'},
 {tag:[tags.operator,tags.punctuation],color:'#adbad1'},
 {tag:[tags.variableName,tags.propertyName],color:'#deebf6'}
]))
const extensions=[python(),palette]
function download(name,data){
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([data]))
 link.download=name
 link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),3000)
}
const identity=n=>[n.path,n.kind,n.from,n.name].join(':')
function tree(index,query,artifacts){
 const root={children:[]},dirs=new Map()
 for(const node of Object.values(index)){
  const path=node.path
  if(artifacts&&node.kind!=='binary'&&/\.(py|[cm]?[jt]sx?)$/i.test(path))continue
  if(query&&!path.toLowerCase().includes(query)&&!flatten(node).some(n=>n.name.toLowerCase().includes(query)))continue
  let parent=root,dir=''
  for(const name of path.split('/').slice(0,-1)){
   dir+=name+'/'
   if(!dirs.has(dir)){
    const folder={name,kind:'folder',path:dir,children:[]}
    dirs.set(dir,folder);parent.children.push(folder)
   }
   parent=dirs.get(dir)
  }
  parent.children.push(node)
 }
 return root.children
}
function Branch({items,ctx,depth=0}){
 const [max,limit]=useState(80)
 return <div className="branch">{items.slice(0,Math.max(max,items.findIndex(n=>identity(n)===ctx.active||ctx.open.has(identity(n))&&ctx.selected?.from>=n.from&&ctx.selected?.to<=n.to&&ctx.selected?.path===n.path)+1)).map(n=>{
  const id=identity(n),open=ctx.open.has(id)||!!ctx.query&&n.kind==='folder'
  const children=ctx.detail?n.children:n.children.filter(x=>['file','folder','binary','class','function','import'].includes(x.kind))
  const canExpand=!!children.length
  const target=n.target&&ctx.index[n.target]
  const dest=target&&(n.kind==='import'?target:flatten(target).find(x=>x.kind==='function'&&x.name===n.symbol))
  return <div key={id} className={'twig '+n.kind}>
    <div className={'vertex '+(ctx.active===id?'chosen':'')}>
    <button aria-expanded={canExpand?open:undefined} title={n.signature||n.name} onClick={()=>ctx.visit(n,true)}>
    <i>{canExpand?open?'−':'+':'·'}</i><strong>{n.name}</strong>
    <small>{n.kind==='folder'?children.length+' items':n.kind+(n.line>1?' · '+n.line:'')}</small></button>
    {n.kind==='function'&&<button className="jump" onClick={()=>ctx.inspect(n)}>Calls ↗</button>}
    {dest&&<button className="jump" title={'Open '+dest.path} onClick={()=>ctx.visit(dest,false)}>↗ {dest.path.split('/').pop()}</button>}
    </div>
    {open&&canExpand&&depth<60&&<Branch items={children} ctx={ctx} depth={depth+1}/>}
   </div>
 })}{items.length>max&&<button onClick={()=>limit(max+80)}>Show more · {items.length-max} remaining</button>}</div>
}
function Binary({path,data}){
 const url=useMemo(()=>URL.createObjectURL(new Blob([data])),[data])
 useEffect(()=>()=>URL.revokeObjectURL(url),[url])
 return <div className="binaryPreview"><b>{path}</b><p>{data.length.toLocaleString()} bytes</p>
 {/\.(png|gif|webp|jpe?g|bmp|ico)$/i.test(path)&&<img src={url} alt={path}/>}
 <p>First {Math.min(128,data.length)} bytes</p>
 <pre>{Array.from(data.slice(0,128),(n,i)=>(i&&i%16===0?'\n':'')+n.toString(16).padStart(2,'0')).join(' ')}</pre></div>
}

export default function Repository({initial,studioFiles,name,back,apply,visible}){
 const [fast,setFast]=useState(null)
 const [mounts,setMounts]=useState([]),[choosing,promptFolder]=useState(false)
 useEffect(()=>{api('folders','GET').then(setMounts).catch(()=>{})},[])
 function openMount(mount){
  if(dirty&&!confirm('Leave your current draft and open another folder?'))return
  promptFolder(false)
  setFast({...mount,began:performance.now(),skip,sourceOnly})
 }
 async function browse(root){
  if(dirty&&!confirm('Leave your current draft and open another folder?'))return
  const began=performance.now()
  const id=await folderSpace(root).catch(()=>newSpace())
  setFast({root,name:root.name,id,began,skip,sourceOnly})
 }
 const shelf=useShelf()
 const [session,setSession]=useState({mode:'Ask'})
 const [space,setSpace]=useState(newSpace)
 const workspace={space,session,setSession,applyBatch:changes=>{
  const next={...files,...changes}
  if(!folderLink&&files['main.py']===''&&Object.keys(files).length===1&&!Object.hasOwn(changes,'main.py')&&session.run?.stack&&session.run.stack!=='python')delete next['main.py']
  commit(next,Object.keys(changes)[0])
  pick('');trace(false);talk(false);fold(false);print('Applied reviewed files to the browser draft. Use Save to folder or Export ZIP to keep your edits.')
 }}
 const [ai,talk]=useState(false),[wrap,soft]=useState(false),[solo,isolate]=useState(false)
 const [cursor,locate]=useState([1,1])
 const [wide,widen]=useState(false),[compact,fold]=useState(false)
 const [folderLink,linkFolder]=useState(null),[skip,setSkip]=useState(true)
 const saving=useRef(false)
 const [home,showHome]=useState(true),[started,start]=useState(false)
 function enter(){start(true);showHome(false);widen(false);fold(true);talk(false);isolate(false);report('');window.scrollTo(0,0)}
 function launch(explore){
  if(dirty&&!window.confirm('Replace your current unsaved draft?'))return
  const next=explore?{...studioSources}:{'main.py':''}
  setSpace(newSpace());linkFolder(null);commit(next,'main.py');setSession({mode:'Ask'});title(explore?'Studio API':'Untitled');enter();queryReset()
  setFlow(false);level(!explore);expand(new Set());toggle(new Set());bind({});arrange({});stash(null);queue([]);basePath('');edit('{}');mark(false);print(explore?'Select a connection to inspect its source.':'Ready to run main.py')
 }
 const [requests,capture]=useState(false),[layout,arrange]=useState({}),[draftGraph,stash]=useState(null)
 const [tracing,trace]=useState(false)
 const manifest='.akki/artifact-links.json'
 const [expanded,toggle]=useState(new Set()),[base,basePath]=useState('')
 const [files,set]=useState(initial),[path,select]=useState(Object.keys(initial)[0]),[label,title]=useState(name)
 const latest=useRef(files);latest.current=files
 const [sourceOnly,restrict]=useState(false),[importNote,report]=useState('')
 const [flow,setFlow]=useState(false)
 const [open,expand]=useState(new Set()),[active,pick]=useState(''),[query,search]=useState(''),[detail,level]=useState(true),[assets,filter]=useState(false)
 const [input,edit]=useState('{}'),[steps,queue]=useState([]),[log,print]=useState('Select a Python file or function to run. Add functions in order to pass each result to the next.')
 const [busy,wait]=useState(false),[modal,dialog]=useState(''),[value,type]=useState(''),[proposal,preview]=useState(null),[previous,undo]=useState(null)
 const [links,bind]=useState({}),[owner,focus]=useState(''),[dirty,mark]=useState(false)
 const folder=useRef(),upload=useRef(),add=useRef(),replace=useRef(),editor=useRef(),cache=useRef(new Map()),pending=useRef()
 useEffect(()=>{const leave=e=>{if(dirty){e.preventDefault();e.returnValue=''}};window.addEventListener('beforeunload',leave);return()=>window.removeEventListener('beforeunload',leave)},[dirty])
 async function warmIndex(incoming){
  const size=Object.keys(incoming).length
  if(size<40||!window.Worker)return
  const next=new Map(),workers=[]
  const batches=indexBatches(incoming,navigator.hardwareConcurrency)
  const parsing=new Set(batches.flatMap(b=>b.paths))
  for(const [path,data] of Object.entries(incoming)){
   if(!parsing.has(path))next.set(path,{data,root:dependencies(analyze(path,data),incoming)})
  }
  try{
   await Promise.all(batches.map(batch=>new Promise((resolve,reject)=>{
    const worker=new Worker('/indexWorker.js?v=3')
    workers.push(worker)
    worker.onerror=e=>reject(Error(e.message||'Index worker could not start'))
    worker.onmessageerror=()=>reject(Error('Unreadable index batch'))
    worker.onmessage=({data})=>{
     for(const root of data.roots)next.set(root.path,{data:incoming[root.path],root})
     report('Indexed '+next.size+' of '+size+' files')
     if(data.done)resolve()
    }
    worker.postMessage(batch)
   })))
   cache.current=next
  }catch{report('Background indexing unavailable. Continuing locally.')}
  finally{for(const worker of workers)worker.terminate()}
 }
 const index=useMemo(()=>{
  const result=Object.create(null),next=new Map()
  const changedSet=cache.current.size!==Object.keys(files).length||Object.keys(files).some(p=>!cache.current.has(p)||/(?:^|\/)(?:vite\.config\.[cm]?[jt]s|tsconfig\.json)$/.test(p)&&cache.current.get(p).data!==files[p])
  for(const p of Object.keys(files).sort()){
   const old=cache.current.get(p)
   const root=old&&old.data===files[p]?old.root:analyze(p,files[p])
   result[p]=!changedSet&&old?.data===files[p]?root:dependencies(root,files)
   next.set(p,{root:result[p],data:files[p]})
  }
  cache.current=next
  return result
 },[files])
 const roots=useMemo(()=>[...new Set(Object.keys(index).flatMap(k=>k.split('/').slice(0,-1).map((_,i)=>k.split('/').slice(0,i+1).join('/')+'/')))], [index])
 const items=useMemo(()=>tree(index,query.toLowerCase(),assets),[index,query,assets])
 const root=index[path],data=files[path],binary=typeof data!=='string'
 const editorExtensions=useMemo(()=>[
  ...(path.endsWith('.py')?extensions:/\.[cm]?[jt]sx?$/.test(path)?[javascript({typescript:/\.[cm]?tsx?$/.test(path),jsx:path.endsWith('x')}),palette]:[]),
  ...(wrap?[EditorView.lineWrapping]:[])
 ],[path,wrap])
 const node=useMemo(()=>root&&flatten(root).find(n=>identity(n)===active)||root,[root,active])
 const fn=node?.kind==='function'&&node.qual&&path.endsWith('.py')?node:null
 const linked=links[owner]||[]
 const section=assets?'Artifacts':flow?'Flow':detail?'Files':'Map'
 workspace.view=section
 workspace.label=label
 const [paletteOpen,paletteShow]=useState(false),[term,findTerm]=useState('')
 const [ratio,resize]=useState(46)
 const [flowStart,pinFlow]=useState(null)
 const [trail,moveTrail]=useState({past:[],future:[]})
 const [recent,setRecent]=useState([])
 const viewport=useRef(null)
 const current=()=>({path,active,section,query,open,expanded,owner,flowStart})
 const remember=()=>moveTrail(t=>({past:[...t.past,current()].slice(-60),future:[]}))
 function navigate(view){
  remember();isolate(false);widen(false);filter(view==='Artifacts');setFlow(view==='Flow');level(view==='Files')
  if(view==='Flow')pinFlow(node.kind==='function'?node:null)
 }
 function travel(backwards){
  const from=backwards?'past':'future',to=backwards?'future':'past'
  const t=trail[from].at(-1)
  if(!t||!index[t.path])return
  moveTrail({...trail,[to]:[...trail[to],current()],[from]:trail[from].slice(0,-1)})
  select(t.path);pick(t.active);focus(t.owner);expand(t.open);toggle(t.expanded);search(t.query)
  level(t.section==='Files');filter(t.section==='Artifacts');setFlow(t.section==='Flow');pinFlow(t.flowStart)
  isolate(false);widen(false);pending.current=flatten(index[t.path]).find(n=>identity(n)===t.active)||index[t.path]
 }
 useEffect(()=>{moveTrail({past:[],future:[]});setRecent([]);pinFlow(null)},[space])
 useEffect(()=>{setRecent(prev=>[path,...prev.filter(p=>p!==path&&index[p])].slice(0,8))},[path,space])
 useEffect(()=>{
  function keys(e){
   if(home||fast||tracing||modal||requests||document.querySelector('.guideDock'))return
   if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='p'){e.preventDefault();findTerm('');paletteShow(true)}
   if(e.key==='Escape')paletteShow(false)
   if(e.altKey&&['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();travel(e.key==='ArrowLeft')}
  }
  window.addEventListener('keydown',keys);return()=>window.removeEventListener('keydown',keys)
 })
 const commands=useMemo(()=>{
  if(!paletteOpen)return []
  const q=term.toLowerCase().trim()
  const hits=['Map','Files','Flow','Artifacts','Ask AI','Execution graph','Requests'].filter(k=>k.toLowerCase().includes(q)).map(k=>({name:k,action:k}))
  for(const p of new Set([...recent,...Object.keys(index)])){
   if(!index[p])continue
   if(p.toLowerCase().includes(q))hits.push({name:p,target:index[p]})
   if(q)for(const n of flatten(index[p]))if(['function','class'].includes(n.kind)&&n.name.toLowerCase().includes(q))hits.push({name:n.name+' · '+p+':'+n.line,target:n})
   if(hits.length>=60)break
  }
  return hits.slice(0,60)
 },[term,index,paletteOpen,recent])
 function executeCommand(item){
  if(!item)return
  paletteShow(false)
  if(item.target){isolate(false);visit(item.target,false)}
  else if(item.action==='Ask AI'){talk(true);widen(false);isolate(false)}
  else if(item.action==='Execution graph')trace(true)
  else if(item.action==='Requests')capture(true)
  else navigate(item.action)
 }
 function visit(n,toggle,keepMap=false){
  if(n.kind!=='folder')remember()
  const id=identity(n),next=new Set(open)
  if(toggle&&next.has(id))next.delete(id);else next.add(id)
  if(n.kind!=='folder')widen(false)
  if(!toggle){
   setFlow(false)
   search('');filter(false);level(!keepMap)
   let dir=''
   for(const bit of n.path.split('/').slice(0,-1)){dir+=bit+'/';next.add(identity({kind:'folder',name:bit,path:dir}))}
   for(const item of flatten(index[n.path]))if(item.from<=n.from&&item.to>=n.to)next.add(identity(item))
  }
  expand(next)
  if(n.kind==='folder'){pick(id);return}
  select(n.path);pick(id)
  if(!assets&&n.kind==='file')focus('')
  if(n.kind==='function')focus(n.path+':'+(n.qual||n.name))
  pending.current=n
 }
 useEffect(()=>{
  const n=pending.current
  if(!n||binary||!visible)return
  pending.current=null
  const frame=requestAnimationFrame(()=>{
   document.querySelector('.repo .vertex.chosen')?.scrollIntoView({block:'nearest',inline:'nearest'})
   const v=editor.current
   if(!v)return
   const start=v.state.doc.line(Math.min(n.line,v.state.doc.lines)).from
   const delta=data.slice(0,n.from).split('\n').pop().length
   const anchor=Math.min(start+delta,v.state.doc.length)
   v.dispatch({selection:{head:anchor,anchor:n.kind==='file'?0:Math.min(v.state.doc.length,anchor+data.slice(n.from,n.to).replaceAll('\r\n','\n').length)},scrollIntoView:true})
  })
  return()=>cancelAnimationFrame(frame)
 },[path,active,open,visible])
 async function saveGraph(g=draftGraph){
  stash(g)
  if(folderLink){
   try{return await saveLocal(g)}
   catch(e){report(e.message);shelf.say(e.message);return}
  }
  const id=await shelf.save({space,session,files,label,links,input,base,layout,path,graph:g,expanded:[...expanded]})
  if(id&&latest.current===files)mark(false)
  return id
 }
 const [switchTo,requestSwitch]=useState('')
 async function reopen(id,confirmed=false){
  if(dirty&&!confirmed){requestSwitch(id);return}
  const snap=await shelf.read(id)
  setSpace(snap.space||newSpace())
  linkFolder(null);enter();setFlow(false);commit(snap.files,snap.path);setSession(snap.session||{mode:"Ask"});title(snap.label);bind(snap.links);edit(snap.input);basePath(snap.base)
  arrange(snap.layout);toggle(new Set(snap.expanded));stash(snap.graph);trace(!!snap.graph)
  expand(new Set());queryReset();queue([]);mark(false);shelf.say('Opened saved graph')
 }
 function queryReset(){search('');filter(false);focus('');pick('');level(false)}
 function commit(next,p=path){
  if(next!==files)setSession(s=>{
   const memory=s.run?persistentMemory(s.run):s.memory
   return {mode:'Ask',turns:s.turns,chatId:s.chatId,memory:memory?{...memory,revision:memory.revision+1}:undefined}
  })
  undo({space,files,path,links,label,steps,layout,draftGraph,base,folderLink});if(next!==files&&draftGraph&&Object.keys(next).length!==Object.keys(files).length)stash(null);shelf.say('');mark(true);set(next);select(p);preview(null)
 }
 function restore(){
  setSession({mode:'Ask'})
  setSpace(previous.space||newSpace());linkFolder(previous.folderLink);basePath(previous.base);arrange(previous.layout);stash(previous.draftGraph);set(previous.files);select(previous.path);bind(previous.links);title(previous.label);queue(previous.steps);pick('');focus('');undo(null);mark(true)
 }
 async function job(action){
  wait(true);fold(false)
  try{await action()}catch(e){if(e.name!=='AbortError'){print("Error: "+e.message);report(e.message)}}finally{wait(false)}
 }
 async function saveLocal(g=draftGraph){
  if(saving.current)return
  saving.current=true
  try{
   let linked=folderLink
   if(!linked){
    if(!window.showDirectoryPicker)throw Error('Folder writing unavailable. Use Export ZIP for a local copy.')
    const root=await window.showDirectoryPicker({mode:'readwrite'})
    linked={root,baseline:Object.create(null),graphBytes:null}
   }
   if(await linked.root.requestPermission({mode:'readwrite'})!=='granted')throw Error('Write access was declined. Draft unchanged.')
   const {written,removed}=await persist(linked,files,{layout,path,links,base,graph:g,expanded:[...expanded]})
   if(!folderLink) setSpace(await folderSpace(linked.root,space).catch(()=>space))
   linkFolder(linked)
   if(latest.current===files)mark(!!removed.length)
   const msg='Saved '+written.length+' files and graph in '+linked.root.name+(removed.length?' / '+removed.length+' removed from draft only. Original files kept.':'')
   report(msg);shelf.say(msg);return true
  }finally{saving.current=false}
 }
 useEffect(()=>{
  function saveKey(e){
   if(!fast&&!home&&!tracing&&visible!==false&&!busy&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){
    e.preventDefault()
    if(window.showDirectoryPicker)job(()=>saveLocal())
    else job(exportRepo)
   }
  }
  window.addEventListener('keydown',saveKey)
  return ()=>window.removeEventListener('keydown',saveKey)
 })
 async function dropFolder(event){
  event.preventDefault()
  if(busy)return
  const items=Array.from(event.dataTransfer.items).filter(item=>item.kind==='file')
  if(items.length!==1||!items[0].getAsFileSystemHandle){
   report('Drop one project folder or choose Open folder.')
   return
  }
  try{
   const root=await items[0].getAsFileSystemHandle()
   if(root?.kind!=='directory'){report('For individual files, choose Open ZIP or files.');return}
   await browse(root)
  }catch{report('Folder access unavailable. Choose Open folder instead.')}
 }
 async function pickFolder(){
  if(!window.showDirectoryPicker)return folder.current.click()
  try{
   const root=await window.showDirectoryPicker({mode:'read'})
   await browse(root)
  }catch(e){if(e.name!=='AbortError')report(e.message+' Use folder copy instead.')}
 }
 function importFiles(e,mode,directory=null,preferred=null,prefix=null){
  let list=directory?[]:Array.from(e.target.files)
  if(e)e.target.value=''
  if(!directory&&!list.length)return
  if(dirty&&['folder','open'].includes(mode)&&!window.confirm('Replace your unsaved draft with the imported project?'))return
  job(async()=>{
   if(mode==='replace'){
    if(list[0].size>134217728)throw Error('Maximum file size is 128 MiB.')
    commit({...files,[path]:decode(new Uint8Array(await list[0].arrayBuffer()))});return
   }
   const began=performance.now()
   let local=null,omitted=0,warning=prefix?' / Scoped to '+prefix:'',incoming
   if(directory){
    report('Scanning '+directory.name)
    const result=await openLocal(directory,{sourceOnly,skip,report})
    incoming=result.files
    list=result.list;omitted=result.omitted
    try{local=await readGraph(directory)}
    catch{warning=' / Cannot read .akki/studio-graph.json. Fix or move it before saving. Original preserved.'}
   }else if(mode==='folder'){
    const sidecar=list.find(f=>f.webkitRelativePath.split('/').slice(1).join('/')===graphPath)
    if(sidecar&&sidecar.size<=8388608)try{local={data:parseGraph(await sidecar.text())}}catch{warning=' / Invalid graph metadata ignored.'}
   }
   const entries=mode==='folder'&&!directory?list.filter(f=>include(f.webkitRelativePath.split('/').slice(1).join('/'),sourceOnly,skip)):list
   if(!incoming){
    report('Reading '+entries.length+' files…')
    incoming=await readRepo(entries,mode==='folder',report)
   }
   report(Object.keys(incoming).length+' imported'+(entries.length<list.length?' · '+(list.length-entries.length)+' excluded by Source only':''))
   setFlow(false);level(true)
   let associations={}
   if(mode!=='add'&&typeof incoming[manifest]==='string'){
    try{
     const meta=JSON.parse(incoming[manifest])
     if(meta.format==='akki-links-v1'&&Object.keys(incoming).length>1){
      associations=Object.fromEntries(Object.entries(meta.links).filter(([k,a])=>Array.isArray(a)&&k.includes(':')).map(([k,a])=>[k,a.filter(p=>typeof p==='string'&&p!==manifest&&Object.hasOwn(incoming,p))]))
      delete incoming[manifest]
     }
    }catch{/* preserve foreign manifests as regular files */}
   }
   if(mode==='open'&&typeof incoming[graphPath]==='string'&&Object.keys(incoming).length>1){
    try{local={data:parseGraph(incoming[graphPath])};delete incoming[graphPath]}catch{/* foreign metadata remains a regular file */}
   }
   const keys=Object.keys(incoming)
   if(mode==='add'){
    if(keys.some(k=>Object.hasOwn(files,k)))throw Error('File already exists. Select the file and use Replace.')
    commit({...files,...incoming},keys[0])
   }else{
    const meta=local?.data
    const start=preferred&&Object.hasOwn(incoming,preferred)?preferred:meta&&Object.hasOwn(incoming,meta.path)?meta.path:startFile(incoming)
    const spaceReady=directory?folderSpace(directory).catch(()=>newSpace()):newSpace()
    if(mode==='folder')await warmIndex(incoming)
    const linked=directory?{root:directory,baseline:Object.assign(Object.create(null),incoming),graphBytes:local?.bytes}:null
    const incomingSpace=await spaceReady
    setSpace(incomingSpace);linkFolder(linked)
    enter();report(keys.length+(keys.length===1?' file':' files')+' imported in '+((performance.now()-began)/1000).toFixed(1)+'s'+(omitted+list.length-entries.length?' / '+(omitted+list.length-entries.length)+' entries skipped':'')+(linked?' / Linked locally. Save to folder writes changes.':' / Browser copy')+warning);level(keys.length===1);commit(incoming,start);setSession({mode:'Ask'})
    title(mode==='folder'?list[0].webkitRelativePath.split('/')[0]:list[0].name.replace(/\.zip$/i,''))
    bind(associations);stash(null);arrange({});focus('');queue([]);basePath('');toggle(new Set());search('');filter(false)
    const opened=new Set()
    let dir=''
    for(const bit of start.split('/').slice(0,-1)){
     dir+=bit+'/';opened.add(identity({kind:'folder',name:bit,path:dir}))
    }
    if(meta){
     arrange(meta.layout||{});stash(meta.graph||null);toggle(new Set(meta.expanded));basePath(typeof meta.base==='string'?meta.base:'')
     bind(Object.fromEntries(Object.entries(meta.links||{}).filter(([,arr])=>Array.isArray(arr)).map(([k,v])=>[k,v.filter(p=>typeof p==='string'&&Object.hasOwn(incoming,p))])))
    }
    mark(false);expand(opened)
   }
   pick('');print('Imported '+keys.length+' files. Use Undo to restore the previous snapshot.')
  })
 }
 function exportRepo(){
  const contents={...files}
  if(!Object.hasOwn(contents,graphPath))contents[graphPath]=JSON.stringify({format:'studio-local-v1',path,layout,base,links,graph:draftGraph,expanded:[...expanded]},null,2)
  if(Object.values(links).some(a=>a.length)){
   if(Object.hasOwn(files,manifest))throw Error('Move '+manifest+' before exporting links.')
   contents[manifest]=JSON.stringify({format:'akki-links-v1',links},null,2)
  }
  download(label+'.zip',pack(contents))
  if(!folderLink)mark(false)
 }
 function run(mode,targets=[],selection=false){
  job(async()=>{
   const project=Object.fromEntries(Object.entries(files).filter(([p])=>p.startsWith(base)).map(([p,v])=>[p.slice(base.length),v]))
   let module=path.slice(base.length)
   if((mode==='script'||mode==='node')&&!path.startsWith(base))throw Error('Choose a file under the execution root.')
   if(selection){
    const v=editor.current
    const range=v.state.selection.main
    if(range.empty)throw Error('Select Python statements in the editor or click a statement in LLD.')
    const source=v.state.sliceDoc(range.from,range.to)
    const indent=v.state.doc.lineAt(range.from).text.match(/^\s*/)[0]
    module='_studio_selection.py'
    while(Object.hasOwn(project,module))module='_'+module
    project[module]='import json,sys\nstate=json.load(sys.stdin)\n'+source.split('\n').map(line=>line.startsWith(indent)?line.slice(indent.length):line).join('\n')+'\nprint(json.dumps(state, default=str))'
   }
   if(Object.keys(project).length>10000||Object.values(project).reduce((n,v)=>n+(typeof v==='string'?new Blob([v]).size:Math.ceil(v.length/3)*4),0)>42000000)throw Error('Execution limit is 10,000 files and 42 MB. Choose a smaller Execution root. Your folder is still editable.')
   const payload=encodeProject(project)
   const r=await api('python-studio','POST',{...payload,memory_id:space,memory_base:base,mode,module:mode.endsWith('suite')?'':module,steps:targets,input:mode.endsWith('suite')?{}:JSON.parse(input)})
   print((r.ok?'PASS':'FAIL')+' · '+r.ms+' ms\n'+r.log)
  })
 }
 function ask(mode){print("");type('');dialog(mode)}
 function submit(e){
  e.preventDefault()
  job(async()=>{
   if(modal==='New file'){
    validate(value)
    if(Object.hasOwn(files,value))throw Error('Path already exists')
    commit({...files,[value]:''},value);pick('')
   }else if(modal==='Remove'){
    const next={...files};delete next[path]
    commit(next,Object.keys(next)[0]);pick('')
    bind(Object.fromEntries(Object.entries(links).map(([key,paths])=>[key,paths.filter(p=>p!==path)])))
   }else if(modal==='Rename function'){
    preview(renamePlan(index,files,fn,value))
   }else if(modal==='AI edit'){
    const source=data.slice(node.from,node.to)
    const result=await askModel('Return only the updated Python function without Markdown. Preserve indentation. '+value+'\n'+source,new AbortController().signal)
    const code=result.replace(/^`{3}(python|py)?\s*|\s*`{3}$/g,'').trimEnd()
    preview({[path]:data.slice(0,node.from)+code+data.slice(node.to)})
   }
   dialog('')
  })
 }
 const ctx={selected:node,open,active,visit,index,detail,query,inspect:n=>{visit(n,false);pinFlow(n);setFlow(true)}}
 const currentStep=fn&&path.startsWith(base)?[moduleName(path.slice(base.length)),fn.qual]:null
 function accept(){
  commit({...files,...proposal});pick('');queue([])
  if(fn&&proposal[path]){
   const renamed=flatten(analyze(path,proposal[path])).find(n=>n.kind==='function'&&n.from===fn.from)
   if(renamed&&renamed.qual!==fn.qual){
    const before=path+':'+fn.qual,after=path+':'+renamed.qual
    const next={...links,[after]:links[before]||[]};delete next[before]
    bind(next);focus(after)
   }
  }
 }
 const compatible=Object.keys(files).length<=48&&Object.keys(files).every(k=>/^[a-zA-Z_]\w{0,60}\.(py|json|txt|csv|md|yaml|yml|xml|tsv|sql|toml|jsonl)$/.test(k)&&typeof files[k]==='string')&&Object.values(files).join('').length<=150000
 if(fast)return <Workspace source={fast} close={()=>setFast(null)} full={(paths,selected,prefix)=>{
  setFast(null)
  if(fast.root){importFiles(null,'folder',fast.root);return}
  if(!paths.some(sourceEntry)){report('No supported source in this folder.');return}
  const list=paths.filter(sourceEntry).map(path=>({
   name:path.split('/').pop(),webkitRelativePath:fast.name+'/'+path,
   handle:{async getFile(){
    const response=await fetch('/api/protected/folders/file',{method:'POST',headers:{'Content-Type':'application/json','X-Studio-Client':'1'},body:JSON.stringify({id:fast.id,path})})
    if(!response.ok)throw Error('Unable to open this source in the full snapshot.')
    return response.blob()
   }}
  }))
  importFiles({target:{files:list}},'folder',null,selected,prefix)
 }}/>
 return <main className={'repo'+(home?' atHome':'')+(wide?' wideMap':'')+(compact?' compact':'')+(ai?' chatting':'')+(solo?' solo':'')} style={visible?{}:{display:'none'}}>
 {requests&&<Requests source={files} inspect={row=>{setSession(s=>({...s,mode:'Repair',repairCapture:row}));capture(false);trace(false);talk(true);widen(false);isolate(false)}} index={index} visit={(n,t)=>{trace(false);visit(n,t)}} close={()=>capture(false)}/>}
 {tracing&&<TraceView linked={!!folderLink} workspace={workspace} applyEdit={(k,v)=>{commit({...files,[k]:v},k);trace(false);pick('');print('Applied model edit to draft. Review and run tests.')}} restored={draftGraph} saveGraph={saveGraph} notice={shelf.notice} index={index} files={files} base={base} entry={fn?path+':'+fn.qual:owner} input={input} edit={edit} close={g=>{stash(g);trace(false)}} source={(n,g)=>{stash(g);trace(false);visit(n,false)}}/>}
 {choosing&&<div className="shade"><div role="dialog" aria-label="Open folder" className="mountChooser">
  <h2>Open folder</h2>
  <p>Choose a project linked to this Studio installation.</p>
  {mounts.map(m=><button key={m.id} onClick={()=>openMount(m)}><FolderOpen/>{m.name}<small>{m.writable?'Editable':'Read only'}</small></button>)}
  <button onClick={()=>{promptFolder(false);pickFolder()}}>Browse this device…</button>
  <button onClick={()=>promptFolder(false)}>Cancel</button>
 </div></div>}
 {home&&<Welcome relink={root=>job(async()=>{
  if(await root.requestPermission({mode:'read'})!=='granted')throw Error('Read permission required. Try Open folder.')
  await browse(root)
 })} dropFolder={dropFolder} openFolder={mounts.length?()=>promptFolder(true):pickFolder} copyFolder={()=>folder.current.click()} skip={skip} setSkip={setSkip} openFiles={()=>upload.current.click()} sourceOnly={sourceOnly} restrict={restrict} busy={busy} message={busy?importNote||'Opening project…':importNote||shelf.notice} saved={shelf.saved} reopen={id=>job(()=>reopen(id))} blank={()=>launch(false)} explore={()=>launch(true)} resume={started?()=>showHome(false):null}/>}
 <header className="workspaceHead">
 <Signature home={()=>{report('');showHome(true)}}/>
 <input aria-label="Repository name" value={label} onChange={e=>title(e.target.value)}/>
 <button title="Undo last change" aria-label="Undo" disabled={busy||!previous} onClick={restore}><Undo2/></button>
 <button onClick={()=>capture(true)}><Activity/>Requests</button>
 <button disabled={busy} onClick={()=>job(()=>saveGraph())}><Save/>{folderLink?'Save to folder':'Browser snapshot'}</button>
 {!folderLink&&window.showDirectoryPicker&&<button disabled={busy} onClick={()=>job(()=>saveLocal())}>Save to folder</button>}
 <select aria-label="Saved graphs" value="" disabled={busy} onChange={e=>{const id=e.target.value;if(id)job(()=>reopen(id))}}><option value="">Saved graphs ({shelf.saved.length})</option>{[...shelf.saved].reverse().map(k=><option key={k}>{k}</option>)}</select><button className="primary" disabled={busy} onClick={()=>trace(true)}><Network/>Execution graph</button>
 {studioFiles!==initial&&studioFiles!==files&&<button disabled={busy} onClick={()=>{setSpace(newSpace());setSession({mode:'Ask'});linkFolder(null);commit(studioFiles,Object.keys(studioFiles)[0]);focus('');pick('');bind({});queue([]);basePath('')}}>Load Studio draft</button>}
 <button title="Export ZIP" aria-label="Export ZIP" disabled={busy} onClick={()=>job(exportRepo)}><Download/></button>
 <button className="askLaunch" aria-pressed={ai} onClick={()=>{talk(!ai);widen(false);isolate(false)}}><Sparkles/>Ask AI</button>
 <input hidden type="file" multiple webkitdirectory="" ref={folder} onChange={e=>importFiles(e,'folder')}/>
 <input hidden type="file" multiple ref={upload} onChange={e=>importFiles(e,'open')}/>
 <input hidden type="file" multiple ref={add} onChange={e=>importFiles(e,'add')}/>
 <input hidden type="file" ref={replace} onChange={e=>importFiles(e,'replace')}/>
 </header>
 <section ref={viewport} style={{'--pane':ratio+'%'}}>
 {paletteOpen&&<div className="shade" onClick={()=>paletteShow(false)}><div className="jumpBox" onKeyDown={e=>{if(e.target.tagName!=='BUTTON')return;const items=[...e.currentTarget.querySelectorAll('input,button')];const i=items.indexOf(e.target);if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();items[i+(e.key==='ArrowDown'?1:-1)]?.focus()}}} role="dialog" aria-label="Jump to" onClick={e=>e.stopPropagation()}>
 <input autoFocus aria-label="Find files, symbols and actions" placeholder="Find files, symbols and actions…" value={term} onChange={e=>findTerm(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&commands.length)executeCommand(commands[0]);if(e.key==='ArrowDown'){e.preventDefault();e.currentTarget.parentElement.querySelector('button')?.focus()}}}/>
 {!commands.length&&<p>No matches. Try a shorter name.</p>}
 {commands.map((item,i)=><button key={i} onClick={()=>executeCommand(item)}>{item.name}</button>)}</div></div>}
 {ai&&!home&&<RepoAssistant workspace={workspace} key={path} path={path} index={index} files={files} fn={fn} close={()=>talk(false)} apply={(k,v)=>{commit({...files,[k]:v},k);pick('');talk(false);fold(false);print('Applied to draft. Review and run tests.')}}/>}
 <article className="mapPanel"><div className="trailBar">
 <button aria-label="Go back" title="Back · Alt + Left" disabled={!trail.past.length} onClick={()=>travel(true)}>←</button>
 <button aria-label="Go forward" title="Forward · Alt + Right" disabled={!trail.future.length} onClick={()=>travel(false)}>→</button>
 <strong title={path}>{section} / {path.split('/').at(-1)}{node.kind==='function'?' / '+node.name:''}</strong>
 <button onClick={()=>{findTerm('');paletteShow(true)}}>Jump · Ctrl P</button></div>{importNote&&<div role="status" className="mapInfo importStatus">{importNote}<button onClick={()=>report('')}>×</button></div>}<nav><button className={!flow&&!detail&&!assets?'tab':''} onClick={()=>navigate('Map')}><Boxes/>Map</button>
 <button className={!flow&&detail&&!assets?'tab':''} onClick={()=>navigate('Files')}><Files/>Files</button>
 <button className={flow?'tab':''} onClick={()=>navigate('Flow')}><Workflow/>Flow</button>
 <button className={assets?'tab':''} onClick={()=>navigate('Artifacts')}><Package/>Artifacts</button>
 <span>{Object.keys(files).length} files</span><button className="expandMap" title={wide?'Show editor':'Expand map'} aria-label={wide?'Show editor':'Expand map'} onClick={()=>widen(!wide)}>{wide?<Minimize2/>:<Maximize2/>}</button></nav>
 <nav><input type="search" aria-label="Search repository" placeholder="Find symbol…" value={query} onChange={e=>search(e.target.value)}/>
 <button onClick={()=>{expand(new Set());toggle(new Set())}}>Collapse</button><button onClick={()=>ask('New file')}><Plus/>File</button><button disabled={busy} onClick={()=>add.current.click()}><Upload/>Upload</button></nav>
 {flow?<SourceFlow files={files} index={index} visit={n=>{visit(n,false);setFlow(true)}} query={query} selected={flowStart}/>:!detail&&!assets?<DependencyMap key={String(wide)+String(home)+String(compact)} files={files} layoutPositions={layout} arrange={arrange} items={items} index={index} links={links} active={path} visit={visit} expanded={expanded} toggle={p=>toggle(new Set([...expanded,p]))}/>:<div className="tree"><Branch items={items} ctx={ctx}/>{!items.length&&<p>No matching files</p>}</div>}
 <footer>{flow?'Expand calls to follow arguments. Open source to edit.':assets?'Choose a file to preview, replace or link.':detail?'Expand a function to inspect its logic. ↗ follows a reference.':'Select a folder to expand, a file for its neighbors or an arrow for source lines.'}</footer>
 </article>
 <article className="editorPanel">
 <div role="separator" aria-label="Resize explorer" aria-orientation="vertical" tabIndex={0} aria-valuenow={ratio} className="splitGrip"
 onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)}
 onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)){const r=viewport.current.getBoundingClientRect();resize(Math.max(26,Math.min(70,Math.round((e.clientX-r.left)*100/r.width))))}}}
 onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight')resize(Math.max(26,Math.min(70,ratio+(e.key==='ArrowLeft'?-2:2))))}}/>
 <div className="fileTabs">{recent.filter(p=>index[p]).map(p=><button key={p} title={p} aria-pressed={p===path} onClick={()=>{visit(index[p],false);if(flow)setFlow(true)}}>{p.split('/').at(-1)}</button>)}</div>
 <nav className="fileBar">
 <button aria-label={solo?'Show map':'Expand editor'} title={solo?'Show map':'Expand editor'} onClick={()=>{talk(false);isolate(!solo)}}>{solo?<PanelLeftOpen/>:<PanelLeftClose/>}</button>
 <FileCode2/><strong title={path}>{path}</strong><span/>
 <button title="Wrap lines" aria-label="Wrap lines" aria-pressed={wrap} onClick={()=>soft(!wrap)}><WrapText/></button>
 <button aria-label="Download file" title="Download file" onClick={()=>download(path.split('/').pop(),raw(data))}><Download/></button>
 <button aria-label="Replace file" title="Replace file" disabled={busy} onClick={()=>replace.current.click()}><RefreshCcw/></button>
 <button aria-label="Remove file" title="Remove file" disabled={busy||Object.keys(files).length===1} onClick={()=>ask('Remove')}><Trash2/></button></nav>
 <nav>
 {currentStep&&<><button onClick={()=>run('pipeline',[currentStep])} disabled={busy}>Run function</button>
 <button onClick={()=>{stash(null);trace(true)}}>Trace calls</button><button onClick={()=>queue([...steps,currentStep])}>+ Path</button>
 {!fn.qual.includes('.')&&<button onClick={()=>ask('Rename function')}>Rename</button>}
 <button onClick={()=>ask('AI edit')}>AI edit</button></>}
 {!binary&&/\.[cm]?[jt]s$/i.test(path)&&<button disabled={busy} onClick={()=>run('node')}><Play/>Run Node</button>}
 {!binary&&path.endsWith('.py')&&<button disabled={busy} onClick={()=>run('script')}><Play/>Run file</button>}
 {!binary&&path.endsWith('.py')&&<button disabled={busy} title="Runs selected statements in a fresh script with JSON input as state" onClick={()=>run('script',[],true)}>Run selection</button>}
 {owner&&assets&&items.length>0&&!/\.(py|[cm]?[jt]sx?)$/i.test(path)&&<button onClick={()=>{mark(true);bind({...links,[owner]:linked.includes(path)?linked.filter(p=>p!==path):[...linked,path]})}}>{linked.includes(path)?'Unlink':'Link'} · {owner}</button>}
 {node?.kind!=='file'&&<small>{node?.signature||node?.name}</small>}
 {node?.kind==='file'&&<small>{root.refs.length} local imports · {flatten(root).filter(n=>n.kind==='function').length} functions</small>}
 </nav>
 {root.warning&&<div className="warning">{root.warning}</div>}
 {linked.length>0&&<nav>Linked to {owner}{linked.map(f=><button key={f} onClick={()=>visit(index[f],false)}>{f}</button>)}</nav>}
 {data===''&&<div className="mapInfo">Empty file · {path}</div>}
 {binary?<Binary path={path} data={data}/>:<div className="code"><CM key={path} theme={oneDark} height="100%" extensions={editorExtensions} onUpdate={u=>{if(u.selectionSet||u.docChanged){const pos=u.state.selection.main.head,l=u.state.doc.lineAt(pos);locate([l.number,pos-l.from+1])}}} value={data} editable={!busy&&!proposal}
 onCreateEditor={v=>{editor.current=v;locate([1,1])}} onChange={v=>{if(v!==data)commit({...files,[path]:data.includes('\r\n')?v.replaceAll('\n','\r\n'):v})}}/></div>}
 <footer className="editorStatus"><Braces/>{binary?'Binary':path.endsWith('.py')?'Python':path.split('.').at(-1).toUpperCase()}<span>{shelf.notice||(dirty?'Local draft':'Snapshot')}</span>{!binary&&<small>Ln {cursor[0]} &nbsp; Col {cursor[1]}</small>}</footer>
 </article>
 </section>
 <article className="consoleDock"><nav><button title={compact?'Show output':'Hide output'} aria-expanded={!compact} onClick={()=>fold(!compact)}><Terminal/>Execution{compact?<ChevronUp/>:<ChevronDown/>}</button>{roots.length>0&&<select aria-label="Execution root" style={{maxWidth:150}} value={base} onChange={e=>{stash(null);basePath(e.target.value);queue([])}}><option value="">Repo root</option>{roots.map(p=><option key={p}>{p}</option>)}</select>}<input aria-label="Repository JSON input" value={input} onChange={e=>edit(e.target.value)}/>
 <button disabled={busy||!steps.length} onClick={()=>run('pipeline',steps)}>Run path</button>
 {Object.keys(files).some(p=>p.startsWith(base)&&!p.split('/').includes('node_modules')&&/(^|\/)(test\/.*|test|.*\.(test|spec))\.[cm]?[jt]s$/.test(p))&&<button disabled={busy} onClick={()=>run('node-suite')}>Node tests</button>}
 <button disabled={busy} onClick={()=>run('suite')}><FlaskConical/>Test repository</button></nav>
 {steps.length>0&&<nav>{steps.map(([mod,fn],i)=><React.Fragment key={i}>{i?'→':''}<button title="Remove from path" onClick={()=>queue(steps.filter((_,j)=>j!==i))}>{mod}.{fn} ×</button></React.Fragment>)}<button onClick={()=>queue([])}>Clear</button></nav>}
 <pre>{busy?'Working…':log}</pre></article>
 {switchTo&&<div className="shade"><div role="dialog"><p>Replace the unsaved draft with {switchTo}?</p>
 <button onClick={()=>requestSwitch('')}>Keep editing</button>
 <button onClick={()=>{requestSwitch('');job(()=>reopen(switchTo,true))}}>Replace draft</button></div></div>}
 {modal&&<div className="shade"><form onSubmit={submit}><b>{modal}</b>{log.startsWith('Error:')&&<p>{log}</p>}
 {modal==='Remove'?<p>Remove {path} from this snapshot?</p>:<input required autoFocus aria-label={modal} value={value} placeholder={modal==='New file'?'src/helpers.py':modal==='Rename function'?'New identifier':'Describe your change'} onChange={e=>type(e.target.value)}/>}
 <small>{modal==='Rename function'?'Review direct imports and calls. Dynamic references and shadowing require manual checks.':modal==='AI edit'?'Sends the selected function to your configured model.':''}</small>
 <footer><button type="button" onClick={()=>dialog('')}>Cancel</button><button disabled={busy} className="primary">{modal==='Remove'?'Remove file':'Continue'}</button></footer></form></div>}
 {proposal&&<div className="shade"><div className="review"><b>Review changes</b><pre>{Object.entries(proposal).map(([k,v])=>createPatch(k,files[k],v)).join('\n')}</pre>
 <footer><button onClick={()=>preview(null)}>Discard</button><button className="primary" onClick={accept}>Apply changes</button></footer></div></div>}
 </main>
}
