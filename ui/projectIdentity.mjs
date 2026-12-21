// Never trust a project ID supplied inside an imported ZIP or graph file.
export const newSpace=()=>crypto.randomUUID().replaceAll('-','')

function directoryDB(){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open('studio-directory-identities',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('folders',{keyPath:'id'})
  req.onerror=()=>reject(req.error)
  req.onsuccess=()=>resolve(req.result)
 })
}

export async function linkedFolders(){
 const db=await directoryDB()
 try{
  return await new Promise((resolve,reject)=>{
   const req=db.transaction('folders','readonly').objectStore('folders').getAll()
   req.onsuccess=()=>resolve(req.result.sort((a,b)=>(b.opened||0)-(a.opened||0)).slice(0,5))
   req.onerror=()=>reject(req.error)
  })
 }finally{db.close()}
}

export async function folderSpace(handle,preferred){
 if(!handle?.isSameEntry)return preferred||newSpace()
 const db=await directoryDB()
 try{
  const transact=(mode,fn)=>new Promise((resolve,reject)=>{
   const tx=db.transaction('folders',mode)
   const req=fn(tx.objectStore('folders'))
   tx.oncomplete=()=>resolve(req.result)
   tx.onabort=()=>reject(tx.error)
  })
  const rows=await transact('readonly',s=>s.getAll())
  for(const row of rows){
   if(await handle.isSameEntry(row.handle).catch(()=>false)){
    await transact('readwrite',s=>s.put({...row,opened:Date.now()}))
    return row.id
   }
  }
  const id=preferred||newSpace()
  await transact('readwrite',s=>s.put({id,handle,opened:Date.now()}))
  return id
 }finally{db.close()}
}
