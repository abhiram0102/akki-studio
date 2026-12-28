import Guide from './Guide.jsx'
import {linkedFolders} from './projectIdentity.mjs'
import React,{useState} from 'react'
import {BookOpen,FolderOpen,FileArchive,ArrowUpRight,ArrowRight,FilePlus2,Workflow,History,GitBranch,X,ChevronRight,Network,CodeXml,Play,Download} from 'lucide-react'
import Landscape from './Landscape.jsx'

export function Signature({home}){
 return <button className="signature" onClick={home} aria-label="Studio home">
 <svg viewBox="0 0 42 40" width="37" height="36" fill="none" aria-hidden="true">
 <path d="M1 33 19 4l4 7-14 22Z" fill="#ffda97"/><path d="m12 33 13-21 16 21H29l-6-10-6 10Z" fill="#e4ae69"/><path d="m25 12 16 21-11-5Z" fill="#ffe8bc"/></svg>
 <b>AKKI <em>Studio</em></b></button>
}

export default function Welcome({relink,dropFolder,openFolder,copyFolder,skip,setSkip,openFiles,sourceOnly,restrict,busy,message,saved,reopen,blank,explore,resume}){
 const [guide,show]=useState(false)
 const [recent,setRecent]=useState([])
 React.useEffect(()=>{linkedFolders().then(setRecent).catch(()=>{})},[])
 return <div className="welcomeStudio" onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault()}} onDrop={dropFolder}>
 <div className="vista">
 <Landscape/>
 <div className="rim">
 <Signature home={()=>window.scrollTo(0,0)}/>
 <Guide view={{screen:'Home',saved:saved.length}}/><button onClick={()=>show(true)}><BookOpen/>Quick guide</button>
 <a href="https://github.com/abhiram0102/akki-studio" target="_blank" rel="noreferrer">GitHub <ArrowUpRight/></a>
 </div>
 <div className="intro">
 <h1>Code, <em>in context.</em></h1>
 <p>Trace connections across your repository, edit functions and watch your code run.</p>
 <div className="actions">
 <button className="gold" disabled={busy} onClick={openFolder}><FolderOpen/>Open folder</button>
 {window.showDirectoryPicker&&<button disabled={busy} onClick={copyFolder}>Folder copy</button>}
 <button disabled={busy} onClick={openFiles}><FileArchive/>Open ZIP or files</button>
 </div>
 {window.DataTransferItem?.prototype?.getAsFileSystemHandle&&<small>Large project? Drop its folder here or use Open folder to skip caches before scanning.</small>}
 <label><input type="checkbox" checked={skip} onChange={e=>setSkip(e.target.checked)}/>Skip dependencies, package caches and build folders</label>
 <label title="Skip dependencies, build output and binary files on folder import"><input type="checkbox" checked={sourceOnly} onChange={e=>restrict(e.target.checked)}/>Source files only for folders</label>
 {message&&<div role="status">{message}</div>}
 </div>
 </div>
 <div className="shelves">
 <div>
 <h2>Get started</h2>
 {recent.map(({id,handle})=><button className="launch" key={id} disabled={busy} onClick={()=>relink(handle)}>
  <i><FolderOpen/></i><div>{handle.name}<small>Reopen linked folder · local index</small></div><ChevronRight/></button>)}
 {resume&&<button className="launch" disabled={busy} onClick={resume}><i><ArrowRight/></i><div>Resume workspace<small>Return to the current draft</small></div><ChevronRight/></button>}
 <button className="launch" disabled={busy} onClick={blank}><i><FilePlus2/></i><div>New project<small>Start with an empty Python file</small></div><ChevronRight/></button>
 <button className="launch" disabled={busy} onClick={explore}><i><Workflow/></i><div>Explore Studio’s source<small>Follow the calls behind this app</small></div><ChevronRight/></button>
 </div>
 <div><h2>Saved graphs</h2>
 {!saved.length?<div className="emptyShelf"><History/><div>No saved graphs yet<small>Reopen a linked graph with Open folder. Browser snapshots appear here.</small></div></div>:
 [...saved].reverse().map(id=><button className="launch" key={id} disabled={busy} onClick={()=>reopen(id)}><i><GitBranch/></i><div>{id.split(' · ').slice(0,-1).join(' · ')}<small>{new Date(id.split(' · ').at(-1)).toLocaleString()}</small></div><ArrowRight/></button>)}
 </div>
 </div>
 {guide&&<div className="shade" onClick={()=>show(false)} onKeyDown={e=>{if(e.key==='Escape')show(false)}}><div className="guideBook" role="dialog" aria-label="Quick guide" onClick={e=>e.stopPropagation()}>
 <button autoFocus aria-label="Close guide" onClick={()=>show(false)}><X/></button><h2>Quick guide</h2>
 {[[Network,'Map the repository','Open a folder or ZIP. In Map, expand folders or select a connection to see the code behind it.'],[CodeXml,'Navigate and edit','In Files, expand functions and follow references. Source edits update the graph. Flow shows arguments and calls.'],[Play,'Run and inspect','Select a Python function and open Execution graph. Set JSON input, run the path and inspect each return. The assistant uses your configured model.'],[Download,'Keep your changes','Save to folder writes changed files and graph metadata locally. Browser snapshots and ZIP exports are separate copies.']].map(([Icon,title,body])=><div className="lesson" key={title}><Icon/><div>{title}<small>{body}</small></div></div>)}
 </div></div>}
 </div>
}
