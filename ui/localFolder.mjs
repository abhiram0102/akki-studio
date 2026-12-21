import {validate,sourceEntry,raw,maxFiles,folderReader} from './repository.mjs'

export const graphPath='.akki/studio-graph.json'
const ignored=new Set(['node_modules','.venv','__pycache__','.next','.pytest_cache','dist','coverage','build','.worktrees','venv','.cache','target'])
const packageStore=/(^|\/)(?:\.pnpm-store|\.local\/share\/pnpm\/store|\.yarn\/(?:cache|unplugged)|\.npm\/_cacache)(?:\/|$)/
function skipDirectory(path,name,sourceOnly,skip){
 return name.toLowerCase()==='.git'||((skip||sourceOnly)&&(ignored.has(name)||packageStore.test(path)))
}
export function include(path,sourceOnly,skip){
 const parts=path.split('/')
 if(path===graphPath||parts.some(p=>p.toLowerCase()==='.git'))return false
 if((skip||sourceOnly)&&(parts.slice(0,-1).some(p=>ignored.has(p))||packageStore.test(path)))return false
 return !sourceOnly||sourceEntry(path)
}
export async function scan(root,{sourceOnly,skip=true,report=()=>{},onFile}={}){
 const list=[],dirs=[[root,'']]
 let omitted=0,failed
 async function walk([dir,prefix]){
  try{
   for await(const [name,handle] of dir.entries()){
    if(failed)return
    const path=prefix+name
    if(handle.kind==='directory'){
     if(skipDirectory(path,name,sourceOnly,skip)){omitted++;continue}
     dirs.push([handle,path+'/'])
    }else if(include(path,sourceOnly,skip)){
     if(list.length>=maxFiles)throw Error('Folder exceeds 100,000 included files. Choose a smaller source root.')
     const item={name,webkitRelativePath:root.name+'/'+path,handle}
     list.push(item)
     if(list.length%250===0)report('Found '+list.length.toLocaleString()+' files')
     if(onFile)await onFile(item)
    }else omitted++
   }
  }catch(error){failed??=error}
 }
 let cursor=0
 while(cursor<dirs.length){
  const batch=dirs.slice(cursor,cursor+8)
  cursor+=batch.length
  await Promise.all(batch.map(walk))
  if(failed)throw failed
 }
 return {list,omitted}
}
export async function openLocal(root,options={}){
 const reader=folderReader(options.report)
 try{
  const result=await scan(root,{...options,onFile:reader.push})
  return {...result,files:await reader.finish()}
 }catch(error){
  reader.cancel(error)
  throw error
 }
}
async function entry(root,path,create=false){
 const parts=validate(path).split('/')
 if(parts.some(p=>p.toLowerCase()==='.git'))throw Error('Git metadata cannot be written')
 const last=parts.pop()
 try{
  for(const segment of parts)root=await root.getDirectoryHandle(segment,{create})
  return await root.getFileHandle(last,{create})
 }catch(e){if(e.name==='NotFoundError'&&!create)return null;throw e}
}
async function bytes(handle){
 return new Uint8Array(await (await handle.getFile()).arrayBuffer())
}
export async function readGraph(root){
 const handle=await entry(root,graphPath)
 if(!handle)return {data:null,bytes:null}
 if((await handle.getFile()).size>8388608)throw Error('Local graph exceeds 8 MiB')
 const source=await bytes(handle)
 return {data:parseGraph(new TextDecoder().decode(source)),bytes:source}
}
export function parseGraph(text){
 const data=JSON.parse(text)
 if(data?.format!=='studio-local-v1'||!Array.isArray(data.expanded)||typeof data.path!=='string')throw Error('Unexpected local graph format')
 const g=data.graph
 if(g&&(!Array.isArray(g.selected)||!Array.isArray(g.extra)||!Array.isArray(g.wires)||!g.wires.every(w=>typeof w?.source==='string'&&typeof w.target==='string')))throw Error('Invalid local graph wires')
 for(const positions of [data.layout,g?.positions])if(positions&&Object.values(positions).some(v=>!Number.isFinite(v?.x)||!Number.isFinite(v?.y)))throw Error('Invalid local map positions')
 return data
}
const equal=(a,b)=>a.length===b.length&&a.every((v,i)=>b[i]===v)
export async function persist(folder,files,meta){
 const {root,baseline}=folder
 const changes=Object.keys(files).filter(p=>!Object.hasOwn(baseline,p)||files[p]!==baseline[p])
 const removed=Object.keys(baseline).filter(p=>!Object.hasOwn(files,p))
 if(changes.includes(graphPath))throw Error('Reserved graph file in project')
 const graph=raw(JSON.stringify({...meta,format:'studio-local-v1'},null,2))
 if(graph.length>8388608)throw Error('Graph exceeds 8 MiB')
 const tasks=changes.map(path=>({path,expected:Object.hasOwn(baseline,path)?raw(baseline[path]):null,data:raw(files[path])}))
 tasks.push({path:graphPath,expected:folder.graphBytes,data:graph})
 async function check({path,expected}){
  const handle=await entry(root,path)
  if(expected==null?!handle:handle&&equal(await bytes(handle),expected))return handle
  throw Error('Disk conflict in '+path+'. Reopen the folder or export your edits before merging.')
 }
 for(const task of tasks)await check(task)
 const written=[]
 for(const task of tasks){
  try{
   const existing=await check(task)
   if(existing&&equal(task.expected,task.data))continue
   const handle=existing||await entry(root,task.path,true)
   const writer=await handle.createWritable()
   try{await writer.write(task.data);await writer.close()}
   catch(e){await writer.abort().catch(()=>{});throw e}
   if(task.path===graphPath)folder.graphBytes=graph
   else{baseline[task.path]=files[task.path];written.push(task.path)}
  }catch(e){throw Error(written.length+' files saved. Failed at '+task.path+' / '+e.message)}
 }
 return {written,removed}
}
