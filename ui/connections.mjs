import {projectRelations,normalizeLocal} from './projectRelations.mjs'
import {flatten,resolveImport} from './repository.mjs'

// Only direct, quoted asset URLs. Avoid resolving through dynamic base URLs.
function htmlLinks(root,text,index,add){
 if(/<base\s/i.test(text))return
 const dir=root.path.slice(0,root.path.lastIndexOf('/')+1)
 const webRoot=dir.split(/(?:^|\/)public\//)[0]
 const prefix=webRoot&&!webRoot.endsWith('/')?webRoot+'/':webRoot
 const tags=/<!--[\s\S]*?-->|<(script|link|a)\b[^>]*>/gi
 let line=1,last=0
 for(const match of text.matchAll(tags)){
  if(!match[1])continue
  const script=match[1].toLowerCase()==='script'
  const nav=match[1].toLowerCase()==='a'
  if(!script&&!nav&&!/\srel\s*=\s*['"]stylesheet['"]/i.test(match[0]))continue
  const url=match[0].match(script?/\ssrc\s*=\s*['"]([^'"]+)['"]/i:/\shref\s*=\s*['"]([^'"]+)['"]/i)?.[1]
  if(!url||/^(?:\w+:|\/\/)/.test(url))continue
  const spec=url.split(/[?#]/)[0]
  if(!spec||nav&&!/\.html?$/i.test(spec)||/[{}$]/.test(spec))continue
  let target
  if(spec.startsWith('/')){
   const possible=[prefix+spec.slice(1),prefix+'public'+spec].filter(p=>Object.hasOwn(index,p))
   if(possible.length===1)target=possible[0]
  }else target=resolveImport(root.path,'./'+spec,index)
  if(!target)continue
  line+=text.slice(last,match.index).split('\n').length-1
  last=match.index
  add({path:root.path,kind:'config',name:url,children:[],line,from:last,to:last+match[0].length},target,nav?'navigation':script?'script':'stylesheet',url)
 }
}

// These are source references. A matching URL does not establish a runtime destination.
export function connections(files,index){
 const definitions=new Map()
 for(const root of Object.values(index)){
  const names=new Map()
  for(const n of flatten(root))if(['function','class'].includes(n.kind))
   names.set(n.name,names.has(n.name)?null:n)
  definitions.set(root.path,names)
 }
 const result=[],routes=new Map(),requests=[]
 function add(node,target,type,detail='',dest){
  if(target && target!==node.path && Object.hasOwn(index,target))
   result.push({from:node.path,to:target,type,detail,node,dest:dest||index[target]})
 }
 for(const root of Object.values(index)){
  const path=root.path,text=files[path],dir=path.slice(0,path.lastIndexOf('/')+1)
  if(typeof text!=='string')continue
  if(/\.html?$/i.test(path))htmlLinks(root,text,index,add)
  projectRelations(root,text,index,add)
  for(const n of flatten(root)){
   if(n.kind==='import'){
    add(n,n.target,n.reexport?'re-export':'import',n.spec||n.name)
    for(const target of n.modules||[])add(n,target,'import',n.name)
   }
   if((n.kind==='call'||n.kind==='render')&&n.direct&&n.target!==path){
    const dest=definitions.get(n.target)?.get(n.symbol)
    if(dest||n.kind==='render')add(n,n.target,n.kind,n.name,dest)
   }
   if(n.kind!=='call'&&n.kind!=='decorator')continue
   const raw=text.slice(n.from,Math.min(n.to,n.from+600))
   if(['require','import'].includes(n.name)){
    const spec=raw.match(/^[^(]+\(\s*['"]((?:\.|@\/)[^'"]+)['"]\s*\)/)?.[1]
    if(spec)add(n,resolveImport(path,spec.split(/[?#]/)[0],files),'import',spec)
   }
   if(/^(?:fs\.)?(?:readFileSync|readFile)$/.test(n.name)||n.name.endsWith('.fulfill')){
    const ref=raw.match(/^[^(]+\(\s*(?:path\s*=\s*)?['"]([.\w/-]+)['"]/)
    if(ref&&!ref[1].startsWith('/'))add(n,normalizeLocal(path,ref[1]),'file reference',ref[1])
   }
   if(n.name==='window.open'){
    const ref=raw.match(/^window\.open\(\s*['"](\/[^'"?#]+\.html)['"]/)
    if(ref&&path.includes('/public/'))add(n,path.split('/public/')[0]+'/public'+ref[1],'navigation',ref[1])
   }
   if(n.name==='os.path.join'&&/^os\.path\.join\(os\.path\.dirname\((?:os\.path\.abspath\(__file__\)|__file__)\),\s*['"]([^'"/]+)['"]\)$/.test(raw))
    add(n,dir+raw.split(/['"]/)[1],'path')
   if(n.direct&&n.symbol==='apiRequest'&&definitions.get(n.target)?.get(n.symbol)){
    const request=raw.match(/^[^(]+\(\s*['"](GET|POST|PUT|PATCH|DELETE)['"]\s*,\s*['"](\/[^'"?#]+)['"]/i)
    const fn=definitions.get(n.target).get(n.symbol)
    const body=files[n.target].slice(fn.from,fn.to)
    if(request&&/apiRequest\(\s*method\s*,\s*url\b/.test(body)&&/\bfetch\(\s*url\s*,\s*\{\s*method\s*[,}]/.test(body))
     requests.push([n,request[1].toUpperCase()+' '+request[2]])
   }
   const route=n.name.match(/^(?:app|router|api|blueprint)\.(route|get|post|put|patch|delete)$/i)
   const uri=raw.match(/^[^(]+\(\s*f?(['"])([^'"]+)\1/)?.[2]
   if(!uri)continue
   if(route&&(path.endsWith('.py')?n.kind==='decorator':n.symbol!=='api'&&/^\s*,/.test(raw.slice(raw.indexOf(uri)+uri.length+1)))&&uri.startsWith('/')&&!/[{:<>]/.test(uri)){
    const methods=route[1]==='route'?(raw.match(/methods\s*=\s*\[([^\]]+)\]/)?.[1].match(/\b(GET|POST|PUT|PATCH|DELETE)\b/g)||(/methods\s*=/.test(raw)?[]:['GET'])):[route[1].toUpperCase()]
    for(const method of methods){
     const key=method+' '+uri
     if(!routes.has(key))routes.set(key,[])
     routes.get(key).push(n)
    }
   }
   // Require a concrete receiver, a forwarding method and fetch in the same client.
   const wrapper=n.name.match(/^(\w+)\.(get|post|put|patch|delete)$/)
   if(wrapper&&n.symbol==='api'&&uri.startsWith('/')){
    const src=files[n.target]
    if(typeof src==='string'&&/\b(?:const|let)\s+api\s*=\s*new\s+ApiClient\s*\(/.test(src)&&
     /\bclass\s+ApiClient\b/.test(src)&&/\bfetch\(\s*url\s*,/.test(src)&&
     new RegExp('\\b'+wrapper[2]+'\\(endpoint[^)]*\\)\\s*\\{[^{}]{0,240}this\\.request\\(endpoint,\\s*\\{\\s*method:\\s*["\\x27]'+wrapper[2].toUpperCase()+'["\\x27]').test(src))
     requests.push([n,wrapper[2].toUpperCase()+' '+uri.split(/[?#]/)[0]])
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
