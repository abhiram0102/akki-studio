import {flatten,resolveImport} from './repository.mjs'

// These are source references. A matching URL does not establish a runtime destination.
export function connections(files,index){
 const result=[],routes=new Map(),requests=[]
 function add(node,target,type,detail='',dest){
  if(target && target!==node.path && Object.hasOwn(index,target))
   result.push({from:node.path,to:target,type,detail,node,dest:dest||index[target]})
 }
 for(const root of Object.values(index)){
  const path=root.path,text=files[path],dir=path.slice(0,path.lastIndexOf('/')+1)
  if(typeof text!=='string')continue
  if(root.name==='Dockerfile'||/^(docker-)?compose\.ya?ml$/.test(root.name)){
   let from=0,line=0
   for(const raw of text.split('\n')){
    const node={...root,from,line:++line,to:from+raw.length,children:[],kind:'config'}
    from+=raw.length+1
    const build=raw.match(/^\s*build:\s*['"]?\.\/([\w./-]+)['"]?\s*$/)
    if(build)add(node,dir+build[1].replace(/\/$/,'')+'/Dockerfile','build')
    if(root.name!=='Dockerfile')continue
    const cmd=raw.match(/^\s*(CMD|ENTRYPOINT)\s+(\[.*\])\s*$/i)
    if(cmd)try{for(const file of JSON.parse(cmd[2]))if(typeof file==='string')add(node,dir+file.replace(/^\.\//,''),'command')}catch{}
    const copy=raw.match(/^\s*COPY\s+((?!--from)[^[]+)$/i)
    if(copy)for(const file of copy[1].trim().split(/\s+/).slice(0,-1))if(!file.startsWith('--'))add(node,dir+file.replace(/^\.\//,''),'copy')
   }
  }
  for(const n of flatten(root)){
   if(n.kind==='import'){
    add(n,n.target,'import',n.name)
    for(const target of n.modules||[])add(n,target,'import',n.name)
   }
   if(n.kind!=='call'&&n.kind!=='decorator')continue
   const raw=text.slice(n.from,Math.min(n.to,n.from+600))
   if(['require','import'].includes(n.name)){
    const spec=raw.match(/^[^(]+\(\s*['"](\.[^'"]+)['"]\s*\)/)?.[1]
    if(spec)add(n,resolveImport(path,spec,files),'import',spec)
   }
   if(n.name==='os.path.join'&&/^os\.path\.join\(os\.path\.dirname\(os\.path\.abspath\(__file__\)\),\s*['"]([^'"/]+)['"]\)$/.test(raw))
    add(n,dir+raw.split(/['"]/)[1],'path')
   const route=n.name.match(/^(?:app|router|api|blueprint)\.(route|get|post|put|patch|delete)$/i)
   const uri=raw.match(/^[^(]+\(\s*f?(['"])([^'"]+)\1/)?.[2]
   if(!uri)continue
   if(route&&(!path.endsWith('.py')||n.kind==='decorator')&&uri.startsWith('/')&&!/[{:<>]/.test(uri)){
    const methods=route[1]==='route'?(raw.match(/methods\s*=\s*\[([^\]]+)\]/)?.[1].match(/\b(GET|POST|PUT|PATCH|DELETE)\b/g)||(/methods\s*=/.test(raw)?[]:['GET'])):[route[1].toUpperCase()]
    for(const method of methods){
     const key=method+' '+uri
     if(!routes.has(key))routes.set(key,[])
     routes.get(key).push(n)
    }
   }
   const method=n.name==='fetch'?(raw.match(/method\s*:\s*['"]([a-z]+)['"]/i)?.[1]||(/^\s*(?:\)|,\s*\{\s*headers\s*:\s*\w+\(\)\s*,?\s*\})/.test(raw.slice(raw.indexOf(uri)+uri.length+1))?'GET':null)):n.name.match(/^(?:requests|httpx|axios)\.(get|post|put|patch|delete)$/)?.[1]
   const url=uri.replace(/^(?:https?:\/\/[^/]+|\{\w+\})(?=\/)/,'').split(/[?#]/)[0]
   if(method&&url.startsWith('/'))requests.push([n,method.toUpperCase()+' '+url])
  }
 }
 for(const [node,key] of requests){
  const matches=routes.get(key)
  if(matches?.length===1)add(node,matches[0].path,'route match',key,matches[0])
 }
 return result
}
