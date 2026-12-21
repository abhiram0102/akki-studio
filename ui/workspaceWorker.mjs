import {scan} from './localFolder.mjs'
import {bucket,extract,resolveEdges,isSource,changedPaths} from './workspaceGraph.mjs'

let recovering=false,source,db,observer,busy=false,again=false,revision,records,paths,handles,dirty=new Set(),timer
const send=(type,fields)=>self.postMessage({type,...fields})
async function request(endpoint,params){
 const r=await fetch('/api/protected/folders/'+endpoint,{method:'POST',headers:{'Content-Type':'application/json','X-Studio-Client':'1'},body:JSON.stringify(params)})
 if(!r.ok)throw Error('Local workspace unavailable. Check your folder permissions.')
 return r.json()
}
function openDB(){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open('studio-graph-index-v4',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('graphs')
  req.onerror=()=>reject(req.error)
  req.onsuccess=()=>resolve(req.result)
 })
}
function storage(touched){
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('graphs',touched?'readwrite':'readonly')
  const store=tx.objectStore('graphs')
  const range=IDBKeyRange.bound([source.id,0],[source.id,63])
  let req
  if(touched){
   const batches=new Map([...touched].map(key=>[key,[]]))
   for(const row of records)batches.get(bucket(row[0]))?.push(row)
   for(const [key,batch] of batches)store.put(batch,[source.id,key])
  }else req=store.getAll(range)
  tx.oncomplete=()=>resolve(req?new Map(req.result.flat()):null)
  tx.onabort=()=>reject(tx.error)
 })
}
async function parallel(list,n,work){
 let i=0
 await Promise.all(Array.from({length:Math.min(n,list.length)},async()=>{
  while(i<list.length)await work(list[i++])
 }))
}
async function inventory(force){
 if(!source.root){
  const info=await request('list',{revision:force?undefined:revision,id:source.id,force})
  if(source.id&&source.id!==info.id)throw Error('Workspace changed. Reload before continuing.')
  source.id=info.id
  source.name=info.name
  source.watching=info.watching
  if(!info.files)return
  return {entries:new Map(Object.entries(info.files)),version:info.revision}
 }
 if(paths&&dirty.size===0&&!force&&observer)return
 const {list}=await scan(source.root,source)
 handles=new Map(list.map(item=>[item.webkitRelativePath.slice(source.root.name.length+1),item.handle]))
 const entries=new Map([...handles.keys()].map(path=>[path,'asset']))
 if(!paths)publish(entries)
 await parallel([...handles.keys()].filter(p=>isSource(p)||p===source.selected),24,async path=>{
  const file=await handles.get(path).getFile()
  entries.set(path,file.size+':'+file.lastModified)
 })
 return {entries}
}
function publish(entries){
 const names=[...entries.keys()].sort()
 send('manifest',{paths:names,name:source.name,id:source.id})
}
async function digest(text){
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
 return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
}
async function update(force){
 const invalid=dirty
 dirty=new Set()
 let listing
 if(source.root&&paths&&invalid.size&&[...invalid].every(p=>handles.has(p))){
  const entries=new Map(paths)
  try{
   await parallel([...invalid],16,async p=>{
    const f=await handles.get(p).getFile()
    entries.set(p,f.size+':'+f.lastModified)
   })
   listing={entries}
  }catch{/* Deleted paths require an inventory. */}
 }
 listing??=await inventory(force||invalid.size>0)
 if(!listing)return
 const {entries,version}=listing
 const assets=[]
 if(paths)for(const [p,stamp] of entries)if(!isSource(p)&&(invalid.has(p)||paths.get(p)!==stamp))assets.push(p)
 const first=!paths
 const structural=first||paths.size!==entries.size||[...entries.keys()].some(p=>!paths.has(p))
 if(structural&&(!first||!source.root))publish(entries)
 if(!records){
  try{db=await openDB();records=source.rebuild?new Map():await storage(false)}catch{db=null}
  if(!(records instanceof Map))records=new Map()
 }
 const {changed,removed}=changedPaths(records,entries,invalid)
 // Only a path-set change can alter resolution of imports in untouched sources.
 const relink=first?removed.length>0||changed.some(p=>!records.has(p)):structural
 if(!structural&&!changed.length&&!removed.length&&!assets.length){
  revision=version
  return
 }
 const next=new Map(records)
 for(const p of removed)next.delete(p)
 // Spread large files across read batches instead of leaving a long tail.
 const sizes=new Map(changed.map(p=>[p,Number(entries.get(p).split(':')[0])]))
 changed.sort((a,b)=>sizes.get(b)-sizes.get(a))
 const batches=[]
 const updated=assets
 let batch=[],bytes=0
 for(const p of changed){
  const size=sizes.get(p)
  if(size>1500000){
   updated.push(p)
   next.set(p,{stamp:entries.get(p),skipped:true,imports:[],symbols:[]})
   continue
  }
  if(batch.length>=(source.root?256:1536)||bytes+size>5800000){batches.push(batch);batch=[];bytes=0}
  batch.push(p);bytes+=size
 }
 if(batch.length)batches.push(batch)
 let done=0,parsed=0,git=0
 await parallel(batches,source.root?1:4,async group=>{
  const packet=source.root?null:await request('index',{id:source.id,paths:group})
  const texts=packet?.files
  git+=packet?.git||0
  await parallel(group,24,async path=>{
   const stamp=entries.get(path)
   let text=texts?.[path]?.[1]
   if(source.root){
    try{
     const file=await handles.get(path).getFile()
     if(file.size<=1500000)text=await file.text()
    }catch{ text=null }
   }
   if(typeof text!=='string'||text.includes('\0')){
    next.set(path,{stamp,error:true,imports:[],symbols:[]})
    updated.push(path)
    return
   }
   const hash=source.root?await digest(text):texts[path][0],old=records.get(path)
   if(old?.hash===hash)next.set(path,{...old,stamp})
   else{
    next.set(path,{...extract(path,text),hash,stamp})
    parsed++
    updated.push(path)
   }
  })
  done+=group.length
  if(first)send('progress',{done,total:changed.length})
 })
 for(const path of relink?next.keys():changed){
  const record=next.get(path)
  record.targets=resolveEdges(path,record.imports,entries)
 }
 paths=entries
 records=next
 revision=version
 if(db&&(changed.length||removed.length||!first&&structural||source.rebuild)){
  const touched=relink||source.rebuild?new Set(Array.from({length:64},(_,i)=>i)):new Set(changed.map(bucket))
  try{await storage(touched)}catch{db=null}
  source.rebuild=false
 }
 let skipped=0,failed=0,edges=0
 const graph=[],excluded=[]
 for(const [p,node] of records){
  if(node.skipped||node.error)excluded.push([p,node.skipped?"Oversized":"Unreadable"])
  if(node.skipped)skipped++
  if(node.error)failed++
  edges+=node.targets.length
  if(node.targets.length||node.symbols.length)graph.push([p,node.targets,node.symbols])
 }
 send('ready',{graph,excluded,edges,parsed,git,skipped,failed,reused:records.size-parsed-skipped-failed,
  updated:first?[]:updated,removed,persistent:!!db,watch:observer||source.watching?'Live':'Polling',count:records.size})
}
async function refresh(force=false){
 if(busy){again=true;return}
 busy=true
 clearTimeout(timer)
 try{
  await update(force)
  if(recovering)send('healthy',{persistent:!!db})
  recovering=false
 }
 catch(error){recovering=true;send('error',{message:error.message});revision=undefined}
 finally{
  busy=false
  timer=setTimeout(()=>refresh(),again?150:source.root?(observer?30000:6000):source.watching?650:2500)
  again=false
 }
}
self.onmessage=({data})=>{
 if(data.type==='open'){
  source=data.source
  if(source.root&&self.FileSystemObserver){
   observer=new FileSystemObserver(events=>{
    for(const e of events){
     dirty.add(e.relativePathComponents.join('/'))
     if(e.relativePathMovedFrom)dirty.add(e.relativePathMovedFrom.join('/'))
    }
    clearTimeout(timer)
    timer=setTimeout(()=>refresh(true),200)
   })
   observer.observe(source.root,{recursive:true}).catch(()=>{observer=null})
  }
  refresh()
 }else if(data.type==='refresh')refresh(true)
 else if(data.type==='selected')source.selected=data.path

}
