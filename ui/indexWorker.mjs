import {analyze,dependencies} from './repository.mjs'
self.onmessage=({data:files})=>{
 const paths=Object.keys(files)
 for(let i=0;i<paths.length;i+=120){
  const roots=paths.slice(i,i+120).map(path=>dependencies(analyze(path,files[path]),files))
  self.postMessage({roots,done:i+roots.length===paths.length})
 }
}
