import {parser} from '@lezer/python'
import {parse} from '@babel/parser'
import {unzipSync,zipSync,strToU8} from 'fflate'

export function validate(path){
 if(!path||path.length>500||/[\\:\x00-\x1f]/.test(path)||path.split('/').some(p=>!p||['.','..','__proto__','constructor','prototype'].includes(p)))throw Error('Unsupported path: '+path)
 return path
}
export function decode(bytes){
 if(bytes.includes(0))return bytes
 try{return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)}
 catch{return bytes}
}
export const raw=value=>typeof value==='string'?strToU8(value):value
export const pack=files=>zipSync(Object.fromEntries(Object.entries(files).map(([path,data])=>[validate(path),raw(data)])),{level:1})
export async function readRepo(list,folder=false){
 const result=Object.create(null)
 let total=0,count=0
 const check=(path,size)=>{
  validate(path)
  if(++count>30000||(total+=size)>128*1024*1024)throw Error('Limit: 30,000 files and 128 MiB uncompressed.')
  if(Object.hasOwn(result,path))throw Error('Duplicate path: '+path)
  result[path]=null
  return true
 }
 for(const file of list){
  const path=folder?file.webkitRelativePath.split('/').slice(1).join('/'):file.name
  if(!folder&&list.length===1&&/\.zip$/i.test(path)){
   if(file.size>134217728)throw Error('Archive exceeds 128 MiB')
   const entries=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:e=>!e.name.endsWith('/')&&check(e.name,e.originalSize)})
   for(const [key,value] of Object.entries(entries))result[key]=decode(value)
  }else{
   check(path,file.size)
   result[path]=decode(new Uint8Array(await file.arrayBuffer()))
  }
 }
 if(!count)throw Error('No files selected')
 return result
}
export const moduleName=path=>path.replace(/\/__init__\.py$/, '').replace(/\.py$/,'').replaceAll('/','.')
export const codeFile=path=>/\.(py|[cm]?[jt]sx?)$/i.test(path)
export function analyze(path,text){
 const root={kind:'file',name:path.split('/').pop(),path,children:[],from:0,to:text.length,line:1}
 if(typeof text!=='string'){root.kind='binary';return root}
 if(!codeFile(path))return root
 if(text.length>1500000){root.warning='Large file · source only';return root}
 const lines=[0]
 for(let i=0;i<text.length;i++)if(text[i]==='\n')lines.push(i+1)
 function add(parent,kind,name,from,to,extra={}){
  let a=0,b=lines.length
  while(a+1<b){const m=(a+b)>>1;if(lines[m]<=from)a=m;else b=m}
  const item={path,kind,name,from,to,line:a+1,children:[],...extra}
  parent.children.push(item)
  return item
 }
 const short=(a,b)=>text.slice(a,Math.min(a+120,b)).replace(/\s+/g,' ')
 try{
 if(path.endsWith('.py')){
  const walk=(node,parent,scope='')=>{
   let next=parent
   if(node.type.isError)root.warning='Incomplete Python syntax'
   const id=node.getChild('VariableName')
   if(['FunctionDefinition','ClassDefinition'].includes(node.name)&&id){
    const name=text.slice(id.from,id.to)
    const kind=node.name==='FunctionDefinition'?'function':'class'
    next=add(parent,kind,name,node.from,node.to,{qual:scope+name,offset:id.from,signature:short(node.from,node.getChild('Body')?.from||node.to)})
    scope+=name+'.'
   }else if(node.name==='CallExpression'){
    const name=short(node.from,node.firstChild.to)
    next=add(parent,'call',name,node.from,node.to,{signature:short(node.from,node.to)})
   }else if(/^(ImportStatement|AssignStatement|ReturnStatement|RaiseStatement|IfStatement|ForStatement|WhileStatement|WithStatement|TryStatement|YieldExpression|ParamList|MatchStatement)$/.test(node.name)){
    next=add(parent,node.name.replace(/Statement|Expression/,'').toLowerCase(),short(node.from,node.to).split(/: /)[0],node.from,node.to)
   }
   for(let child=node.firstChild;child;child=child.nextSibling)walk(child,next,scope)
  }
  walk(parser.parse(text).topNode,root)
 }else{
  const tree=parse(text,{sourceType:'unambiguous',plugins:['jsx','typescript','decorators-legacy'],errorRecovery:true})
  function walk(node,parent,owner){
   if(!node?.type)return
   let next=parent
   const type=node.type
   if(/Function|Method/.test(type)&&node.body||type==='ClassDeclaration'){
    const id=node.id||node.key||owner?.id||owner?.key
    next=add(parent,type==='ClassDeclaration'?'class':'function',id?.name||'(anonymous)',node.start,node.end,{signature:short(node.start,node.body.start)})
   }else if(type==='CallExpression'||type==='NewExpression'){
    next=add(parent,'call',short(node.callee.start,node.callee.end),node.start,node.end,{signature:short(node.start,node.end)})
   }else if(/^(ImportDeclaration|ReturnStatement|IfStatement|ForStatement|ThrowStatement|VariableDeclarator)$/.test(type)){
    next=add(parent,type.replace(/Statement|Declaration/,'').toLowerCase(),short(node.start,node.end),node.start,node.end)
   }
   for(const val of Object.values(node))if(Array.isArray(val))val.forEach(v=>walk(v,next,node));else if(val?.type)walk(val,next,node)
  }
  walk(tree.program,root)
 }
 }catch(e){root.warning=e.message}
 return root
}
export function flatten(node,out=[]){
 out.push(node)
 for(const child of node.children)flatten(child,out)
 return out
}
export function resolveImport(path,spec,files){
 const py=path.endsWith('.py')
 const parts=path.split('/').slice(0,-1)
 let base=''
 if(py){
  const dots=spec.match(/^\.+/)?.[0].length||0
  if(dots)base=parts.slice(0,Math.max(0,parts.length-dots+1)).join('/')
  spec=spec.slice(dots).replaceAll('.','/')
 }else if(spec.startsWith('.'))base=parts.join('/')
 const stack=base?base.split('/'):[]
 for(const bit of spec.split('/'))if(bit==='..')stack.pop();else if(bit&&bit!=='.')stack.push(bit)
 const prefix=stack.join('/')
 const endings=py?['.py','/__init__.py']:['','.js','.jsx','.ts','.tsx','/index.js','/index.ts','/index.tsx']
 return endings.map(e=>prefix+e).find(p=>Object.hasOwn(files,p))
}
export function dependencies(root,files){
 const aliases=new Map(),refs=[]
 const text=files[root.path]
 for(const n of flatten(root)){
  if(n.kind!=='import')continue
  const line=text.slice(n.from,n.to)
  const py=root.path.endsWith('.py')
  const m=py?line.match(/^from\s+([\w.]+)\s+import\s+([\s\S]+)/):line.match(/^import\s+(.+?)\s+from\s+['"](.+?)['"]/s)
  const spec=py?m?.[1]||line.match(/^import\s+([\w.]+)/)?.[1]:m?.[2]
  if(!spec)continue
  const path=resolveImport(root.path,spec,files)
  if(!path)continue
  n.target=path
  refs.push(path)
  if(!m){aliases.set(line.split(/\s+as\s+/)[1]||spec,{path});continue}
  for(const part of m[py?2:1].replace(/[{}()]/g,'').split(',')){
   const [name,alias]=part.trim().split(/\s+as\s+/)
   aliases.set(alias||name,{path,name:name==='*'?null:name})
  }
 }
 for(const n of flatten(root)){
  if(n.kind!=='call')continue
  const parts=n.name.split('.'),ref=aliases.get(parts[0])
  n.target=ref?.path||root.path
  n.symbol=ref?.name||parts.at(-1)
 }
 root.refs=[...new Set(refs)]
 return root
}
export function encodeProject(files){
 const binary={},source={}
 for(const [path,value] of Object.entries(files)){
  validate(path)
  if(typeof value==='string')source[path]=value
  else{
   let str=''
   for(let i=0;i<value.length;i+=32768)str+=String.fromCharCode(...value.subarray(i,i+32768))
   binary[path]=btoa(str)
  }
 }
 return {files:source,binary}
}

// Only rewrite direct Python imports and statically resolved calls. Review the diff before applying.
export function renamePlan(index,files,fn,name){
 if(!/^[A-Za-z_]\w*$/.test(name)||name===fn.name||!fn.qual||fn.qual.includes('.'))throw Error('Choose a new top-level Python identifier.')
 const updated={}
 for(const root of Object.values(index)){
  if(!root.path.endsWith('.py'))continue
  const src=files[root.path],changes=new Set()
  for(const n of flatten(root)){
   if(n.kind==='function'&&n.path===fn.path&&n.qual===name)throw Error('Name already exists')
   if(n.kind==='import'&&n.target===fn.path){
    const raw=src.slice(n.from,n.to)
    const start=raw.indexOf(' import ')
    if(start>=0){
     const re=new RegExp('(?:^|[, (\\n])('+fn.name+')(?!\\w)','g')
     for(const match of raw.slice(start+8).matchAll(re)){
      const pos=start+8+match.index+match[0].length-fn.name.length
      if(!/\bas\s*$/.test(raw.slice(0,pos)))changes.add(n.from+pos)
     }
    }
   }
   if(n.kind==='call'&&n.target===fn.path&&n.symbol===fn.name&&(n.name===fn.name||n.name.endsWith('.'+fn.name)&&n.path!==fn.path))
    changes.add(n.from+n.name.length-fn.name.length)
  }
  if(root.path===fn.path)changes.add(fn.offset)
  if(changes.size){
   let out=src
   for(const pos of [...changes].sort((a,b)=>b-a))out=out.slice(0,pos)+name+out.slice(pos+fn.name.length)
   if(analyze(root.path,out).warning)throw Error('Check syntax in '+root.path)
   updated[root.path]=out
  }
 }
 return updated
}
