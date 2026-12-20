// Never trust a project ID supplied inside an imported ZIP or graph file.
export const newSpace=()=>crypto.randomUUID().replaceAll('-','')

export async function folderSpace(handle,preferred){
 if(!handle?.isSameEntry)return preferred||newSpace()
 const db=await new Promise((resolve,reject)=>{
  const req=indexedDB.open('studio-directory-identities',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('folders',{keyPath:'id'})
  req.onerror=()=>reject(req.error)
  req.onsuccess=()=>resolve(req.result)
 })
 try{
  const transact=(mode,fn)=>new Promise((resolve,reject)=>{
   const tx=db.transaction('folders',mode)
   const req=fn(tx.objectStore('folders'))
   tx.oncomplete=()=>resolve(req.result)
   tx.onabort=()=>reject(tx.error)
  })
  const rows=await transact('readonly',s=>s.getAll())
  for(const row of rows){
   if(await handle.isSameEntry(row.handle).catch(()=>false))return row.id
  }
  const id=preferred||newSpace()
  await transact('readwrite',s=>s.put({id,handle}))
  return id
 }finally{db.close()}
}
