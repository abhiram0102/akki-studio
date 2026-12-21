// Only literal references to existing workspace paths. Never execute project configuration.
function normalize(dir,spec){
 const parts=dir.split('/').filter(Boolean)
 for(const bit of spec.split('/')){
  if(bit==='..'){if(!parts.length)return;parts.pop()}
  else if(bit&&bit!=='.')parts.push(bit)
 }
 return parts.join('/')
}
export function normalizeLocal(path,spec){
 return normalize(path.slice(0,path.lastIndexOf('/')+1),spec)
}
export function projectRelations(root,text,index,add){
 const path=root.path,dir=path.slice(0,path.lastIndexOf('/')+1)
 const docs=/\.md$/i.test(path),pkg=root.name==='package.json'
 const docker=/^Dockerfile(?:\..+)?$/.test(root.name)
 const compose=/^(?:docker-)?compose(?:\.[\w-]+)?\.ya?ml$/.test(root.name)||/\.ya?ml$/.test(path)&&/^services:\s*$/m.test(text)
 const shell=/\.sh$/.test(path)
 if(!docs&&!pkg&&!compose&&!docker&&!shell&&!/\.css$/.test(path))return
 let offset=0,line=0,buildIndent=-1,context='.',scripts
 if(pkg){
  try{scripts=JSON.parse(text).scripts||{}}catch{return}
 }
 for(const raw of text.split('\n')){
  const node={path,kind:'config',name:root.name,from:offset,to:offset+raw.length,line:++line,children:[]}
  offset+=raw.length+1
  const seen=new Set()
  function link(spec,type,base=dir){
   if(!spec||spec.startsWith('/')||/[:$*{}\\]/.test(spec))return
   const target=normalize(base,spec.split(/[?#]/)[0])
   if(!target||!Object.hasOwn(index,target)||seen.has(target))return
   seen.add(target)
   add(node,target,type,spec)
  }
  if(docs){
   // Record only a matching literal suffix under a containing project.
   // The environment variable's runtime value remains unknown.
   for(const m of raw.matchAll(/\$[A-Z_][A-Z_0-9]*\/([.\w-]+\/[.\w/-]+\.\w+)\b/g)){
    const possible=[]
    const parts=dir.split('/').filter(Boolean)
    for(let i=parts.length;i>=0;i--){
     const base=parts.slice(0,i).join('/')
     if(Object.hasOwn(index,normalize(base,m[1])))possible.push(base)
    }
    if(possible.length===1)link(m[1],'path suffix',possible[0])
   }
   for(const m of raw.matchAll(/\]\(([^()\s]+)\x29|\x60([^\x60\n]+)\x60/g)){
    const spec=m[1]||m[2]
    if(!spec.startsWith('#'))link(spec,'documentation')
   }
   for(const m of raw.matchAll(/(?:^|[\s(\x60"'])([\w.-]+(?:\/[\w.-]+)+\.[a-z0-9]+)(?=[\s)\x60"',:]|$)/gi))
    link(m[1],'documentation')
   continue
  }
  if(/^\s*#/.test(raw))continue
  if(pkg||shell){
   let cmd=raw
   if(pkg){
    const key=raw.match(/^\s*"([^"]+)"\s*:/)?.[1]
    if(!Object.hasOwn(scripts,key)||typeof scripts[key]!=='string')continue
    cmd=scripts[key]
   }
   for(const m of cmd.matchAll(/(?:^|[\s=])['"]?([./\w-]+\.(?:[cm]?[jt]sx?|py|sh|css|json|ya?ml))['"]?(?=\s|$|[;&|])/g))
    link(m[1],'script reference')
   continue
  }
  if(compose){
   const m=raw.match(/^(\s*)(build|context|dockerfile):\s*['"]?([.\w/-]*)['"]?\s*(?:#.*)?$/)
   if(raw.trim()&&raw.search(/\S/)<=buildIndent)buildIndent=-1
   if(!m)continue
   const [,indent,key,value]=m
   if(key==='build'){
    buildIndent=indent.length
    context=value||'.'
    if(value)link(value+'/Dockerfile','build')
   }else if(buildIndent>=0&&key==='context')context=value
   else if(buildIndent>=0&&key==='dockerfile')link(context+'/'+value,'build')
  }else if(docker){
   const parts=raw.match(/^\s*COPY\s+((?!--from)[^[]+)$/i)
   if(parts)for(const file of parts[1].trim().split(/\s+/).slice(0,-1))link(file,'copy')
   const command=raw.match(/^\s*(CMD|ENTRYPOINT)\s+(\[.*\])\s*$/i)
   if(command)try{for(const file of JSON.parse(command[2]))if(typeof file==='string')link(file,'command')}catch{}
  }else{
   const match=raw.match(/^\s*@import\s+(?:url\()?["']([^"']+)["']/)
   if(match)link(match[1],'stylesheet')
  }
 }
}

export function entryPath(rows,target){
 const next=new Map(),prior=new Map(),queue=[]
 for(const row of rows){
  if(!['script','import','render','call','re-export'].includes(row.type))continue
  if(row.type==='script'&&!prior.has(row.from)){prior.set(row.from,null);queue.push(row.from)}
  if(!next.has(row.from))next.set(row.from,[])
  next.get(row.from).push(row)
 }
 for(let i=0;i<queue.length;i++){
  if(queue[i]===target)break
  const edges=next.get(queue[i])||[]
  edges.sort((a,b)=>Number(a.type==='import')-Number(b.type==='import'))
  for(const edge of edges)if(!prior.has(edge.to)){
   prior.set(edge.to,edge);queue.push(edge.to)
  }
 }
 const result=[]
 for(let edge=prior.get(target);edge;edge=prior.get(edge.from))result.unshift(edge)
 return result
}