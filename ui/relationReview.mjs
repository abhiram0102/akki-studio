// Build auditable candidates in one pass. A literal name alone never adds an edge.
export function leads(files,missing){
 const names=new Map(),matches=new Map()
 for(const p of Object.keys(files)){
  const name=p.split('/').at(-1)
  names.set(name,names.has(name)?null:p)
 }
 for(const [source,text] of Object.entries(files)){
  if(typeof text!=='string'||text.length>1500000)continue
  let last=0,line=1
  for(const m of text.matchAll(/[\w./-]+\.(?:md|py|[cm]?[jt]sx?|css|html|json|ya?ml|sh|sql|toml)\b/gi)){
   const token=m[0],target=names.get(token.split('/').at(-1))
   if(!target||source===target||!missing.has(source)&&!missing.has(target)||token.length>180)continue
   if(token.includes('/')&&!('/'+target).endsWith('/'+token.replace(/^\.?\//,'')))continue
   line+=text.slice(last,m.index).split('\n').length-1
   last=m.index
   const key=source+'\n'+target
   if(!matches.has(key))matches.set(key,{source,target,line,token,from:m.index,to:m.index+token.length})
  }
 }
 function score(r){
  return (r.source.startsWith('.')?-8:0)+(r.target.startsWith('.')?-4:0)+
   (r.source.endsWith('.md')?0:2)+(r.token.includes('/')?1:0)+
   (r.source.split('/')[0]===r.target.split('/')[0]?2:0)
 }
 return [...matches.values()].sort((a,b)=>score(b)-score(a))
}