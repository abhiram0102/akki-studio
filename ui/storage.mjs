export function dbAction(mode,action){
 return new Promise((resolve,reject)=>{
  const open=indexedDB.open('studio-project-graphs',1)
  open.onupgradeneeded=()=>open.result.createObjectStore('graphs',{keyPath:'id'})
  open.onerror=()=>reject(open.error)
  open.onsuccess=()=>{
   const db=open.result,tx=db.transaction('graphs',mode)
   const req=action(tx.objectStore('graphs'))
   tx.oncomplete=()=>{db.close();resolve(req.result)}
   tx.onabort=()=>{db.close();reject(tx.error)}
  }
 })
}

export function dragPositions(previous,changes,key=id=>id){
 const points=changes.filter(c=>c.type==='position'&&c.position)
 return points.length?{...previous,...Object.fromEntries(points.map(c=>[key(c.id),c.position]))}:previous
}
