import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,writeFile,stat,mkdir,rm,readdir} from 'node:fs/promises'
import {join,basename} from 'node:path'
import {tmpdir} from 'node:os'
import {openLocal,scan,readGraph,persist,graphPath,include} from './localFolder.mjs'
import {indexBatches,analyze,dependencies,readRepo,pack} from './repository.mjs'

// Exercise the folder contract using real temporary files on Node.
function directory(dir){
 async function resolve(name,create,isDir){
  const path=join(dir,name)
  if(create&&isDir)await mkdir(path,{recursive:true})
  if(create&&!isDir)await writeFile(path,'',{flag:'a'})
  try{await stat(path)}catch(e){if(e.code==='ENOENT')throw new DOMException(name,'NotFoundError');throw e}
  return isDir?directory(path):{
   kind:'file',getFile:async()=>new File([await readFile(path)],name),
   createWritable:async()=>({write:bytes=>writeFile(path,bytes),close:async()=>{},abort:async()=>{}})
  }
 }
 return {name:basename(dir),kind:'directory',
  getDirectoryHandle:(n,o)=>resolve(n,o.create,true),
  getFileHandle:(n,o)=>resolve(n,o.create,false),
  async *entries(){for(const e of await readdir(dir,{withFileTypes:true}))yield [e.name,await resolve(e.name,false,e.isDirectory())]}}
}

test('local folder round trip preserves unrelated files, binaries, edits and graph with no code in metadata',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'studio-local-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const root=directory(dir)
 const original=await readFile('ui/storage.mjs','utf8')
 const updated=await readFile('ui/localFolder.mjs','utf8')
 await writeFile(join(dir,'storage.mjs'),original)
 await writeFile(join(dir,'image.bin'),new Uint8Array([0,1,255]))
 await mkdir(join(dir,'node_modules'))
 const {list,omitted}=await scan(root)
 assert.equal(omitted,1)
 const files=await readRepo(list,true)
 const folder={root,baseline:{...files},graphBytes:null}
 const meta={path:'storage.mjs',expanded:['src/'],layout:{src:{x:10,y:20}},graph:{selected:['a'],extra:[],wires:[{source:'a',target:'b'}]}}
 const next={'storage.mjs':updated,'nested/local.mjs':original}
 const result=await persist(folder,next,meta)
 assert.equal(result.written.length,2)
 assert.deepEqual(result.removed,['image.bin'])
 assert.equal(await readFile(join(dir,'storage.mjs'),'utf8'),updated)
 assert.equal(await readFile(join(dir,'nested/local.mjs'),'utf8'),original)
 assert.deepEqual(new Uint8Array(await readFile(join(dir,'image.bin'))),files['image.bin'])
 const {data}=await readGraph(root)
 assert.deepEqual(data.graph,meta.graph)
 assert.deepEqual(data.layout,meta.layout)
 assert.ok(!Object.hasOwn(data,'files'))
 assert.equal((await persist(folder,next,meta)).written.length,0)
 await writeFile(join(dir,'nested/local.mjs'),'external change')
 await assert.rejects(persist(folder,{'storage.mjs':original,'nested/local.mjs':updated},meta),/Disk conflict/)
 assert.equal(await readFile(join(dir,'storage.mjs'),'utf8'),updated)
 assert.equal(await readFile(join(dir,'nested/local.mjs'),'utf8'),'external change')
 await writeFile(join(dir,graphPath),'external graph change')
 await assert.rejects(persist(folder,next,meta),/Disk conflict/)
})
test('folder imports exceed the old count cap while archive limits remain separate',async()=>{
 const file=new File([''], 'blank.txt')
 const list=Array.from({length:30001},(_,i)=>({name:i+'.txt',size:file.size,arrayBuffer:()=>file.arrayBuffer()}))
 assert.equal(Object.keys(await readRepo(list,true)).length,30001)
 assert.equal(include('.git/HEAD',false,false),false)
 assert.equal(include('src/node_modules/package/index.js',false,true),false)
 assert.equal(include('src/node_modules/package/index.js',false,false),true)
 assert.equal(include('src/service.ts',true,true),true)
 await assert.rejects(readRepo([{name:'large',size:513*1024*1024}],true),/512 MiB/)
 await assert.rejects(readRepo([new File([pack({'a.txt':'one'})],'x.zip'),...list]),/30,000/)
})

test('package caches are opt-out, not the entire .local directory',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'studio-cache-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const cache='.local/share/pnpm/store/v10/files'
 await mkdir(join(dir,cache),{recursive:true})
 await writeFile(join(dir,cache,'index.js'),'package')
 await writeFile(join(dir,'.local','index.js'),'workspace')
 const root=directory(dir)
 const {files,omitted}=await openLocal(root)
 assert.equal(omitted,1)
 assert.deepEqual(Object.keys(files),['.local/index.js'])
 assert.equal(include(cache+'/index.js',false,true),false)
 assert.equal(include(cache+'/index.js',true,false),false)
 assert.equal(include('src/pnpm/store/index.js',false,true),true)
 assert.equal((await openLocal(root,{skip:false})).files[cache+'/index.js'],'package')
})

test('parallel imports preserve every file and reject duplicate paths',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'studio-stream-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const expected={}
 for(let i=0;i<12;i++){
  await mkdir(join(dir,String(i)))
  for(let j=0;j<10;j++){
   const path=i+'/'+j+'.txt'
   await writeFile(join(dir,path),path)
   expected[path]=path
  }
 }
 const {files}=await openLocal(directory(dir))
 assert.deepEqual({...files},expected)
 const entry=new File(['data'],'same.txt')
 await assert.rejects(readRepo([entry,entry],true),/Duplicate/)
})

test('parallel index preserves cross-worker imports and avoids cloning assets',()=>{
 const files=Object.fromEntries(Array.from({length:200},(_,i)=>['src/'+i+'.js','export const value = '+i]))
 files['src/start.js']="import {value} from '@/1.js'"
 files['vite.config.js']="  '@': path.resolve(__dirname, 'src')"
 files['archive.zip']=new Uint8Array(1024)
 const jobs=indexBatches(files,8)
 assert.equal(jobs.length,3)
 const paths=jobs.flatMap(j=>j.paths)
 assert.equal(new Set(paths).size,202)
 assert.equal(paths.length,202)
 for(const job of jobs){
  assert.equal(job.files['archive.zip'],null)
  for(const p of job.paths){
   const root=dependencies(analyze(p,job.files[p]),job.files)
   assert.deepEqual(root,dependencies(analyze(p,files[p]),files))
   if(p==='src/start.js')assert.deepEqual(root.refs,['src/1.js'])
  }
 }
})
