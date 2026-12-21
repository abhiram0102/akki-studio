import {analyze,dependencies} from './repository.mjs'
self.onmessage=({data})=>{
 // Existing tabs may still send the previous path-to-source object.
 const files=Array.isArray(data.paths)?data.files:data
 const paths=Array.isArray(data.paths)?data.paths:Object.keys(files)
 for(let i=0;i<paths.length;i+=32){
  const roots=paths.slice(i,i+32).map(path=>dependencies(analyze(path,files[path]),files))
  self.postMessage({roots,done:i+roots.length===paths.length})
 }
}
