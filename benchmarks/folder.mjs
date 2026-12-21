// Read-only filesystem measurement. No browser IPC, React rendering, or code execution.
import {readdir,stat,readFile} from 'node:fs/promises'
import {basename,join,resolve} from 'node:path'
import {openLocal} from '../ui/localFolder.mjs'
import {analyze,dependencies,startFile} from '../ui/repository.mjs'
import {connections} from '../ui/connections.mjs'

function directory(dir){
 return {kind:'directory',name:basename(dir),async *entries(){
  for(const item of await readdir(dir,{withFileTypes:true})){
   const path=join(dir,item.name)
   if(item.isDirectory())yield [item.name,directory(path)]
   if(item.isFile())yield [item.name,{kind:'file',async getFile(){
    const {size}=await stat(path)
    return {size,arrayBuffer:async()=>{
     const data=await readFile(path)
     return data.byteOffset===0&&data.buffer.byteLength===data.length?data.buffer:data.buffer.slice(data.byteOffset,data.byteOffset+data.length)
    }}
   }}]
  }
 }}
}
if(!process.argv[2])throw Error('Provide a project directory')
const root=directory(resolve(process.argv[2]))
const options={sourceOnly:process.argv.includes('--source')}
const start=performance.now()
const elapsed=()=>Math.round(performance.now()-start)
const {list,omitted,files}=await openLocal(root,options)
console.log({included:list.length,omitted,elapsedMs:elapsed()})
const entry=startFile(files)
const readMs=elapsed()
const index=Object.fromEntries(Object.keys(files).sort().map(path=>[path,dependencies(analyze(path,files[path]),files)]))
const indexMs=elapsed()
console.log({entry,readMs,indexMs,connections:connections(files,index).length,totalMs:elapsed()})
