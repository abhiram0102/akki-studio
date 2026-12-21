// Fast static index. Store symbol names, import specifiers and source lines only.
// Full syntax trees are still built by the detailed Studio editor.
export const isSource=p=>/\.(?:py|[cm]?[jt]sx?)$/i.test(p)
export function extract(path,text){
 const imports=[],symbols=[],py=path.endsWith('.py')
 let line=0,block=''
 for(const raw of text.split('\n')){
  line++
  const s=raw.trimStart()
  if(block){
   if(s.includes(block))block=''
   continue
  }
  if(!s||s.length>5000||s.startsWith('#')||s.startsWith('//'))continue
  const delimiter=py?(/^(?:'''|""")/.exec(s)?.[0]):s.startsWith('/*')?'*/':''
  if(delimiter){
   if(!s.slice(2).includes(delimiter))block=delimiter
   continue
  }
  const def=py?/^(?:async\s+)?(?:def|class)\s+(\w+)/:/^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function|class|interface|const|type|enum)\s+([\w$]+)/
  const name=def.exec(s)?.[1]
  if(name)symbols.push([name,line])
  if(py){
   const from=/^from\s+([\w.]+)\s+import\s+(.+)/.exec(s)
   const spec=from?.[1]||/^import\s+(.+)/.exec(s)?.[1]
   if(!spec)continue
   if(from){
    imports.push([spec,line])
    for(const item of from[2].replace(/[()]/g,'').split(',')){
     const child=/^\s*(\w+)/.exec(item)?.[1]
     if(child)imports.push([spec+(spec.endsWith('.')?'':'.')+child,line])
    }
   }else for(const item of spec.split(',')){
    const mod=/^\s*([\w.]+)/.exec(item)?.[1]
    if(mod)imports.push([mod,line])
   }
  }else{
   const spec=/(?:^import\s*|^.*?\bfrom\s*|\brequire\(\s*|\bimport\(\s*)['"]([./][^'"]+)['"]/.exec(s)?.[1]
   if(spec)imports.push([spec,line])
  }
 }
 return {symbols,imports}
}
export function resolveEdges(path,imports,paths){
 const py=path.endsWith('.py'),dir=path.split('/').slice(0,-1)
 const edges=new Map()
 for(const [spec,line] of imports){
  const dots=spec.match(/^\.+/)?.[0].length||0
  const parts=py?(dots?dir.slice(0,Math.max(0,dir.length-dots+1)):[]):[...dir]
  const rest=py?spec.slice(dots).replaceAll('.','/'):spec
  for(const part of rest.split('/')){
   if(part==='..')parts.pop()
   else if(part&&part!=='.')parts.push(part)
  }
  const base=parts.join('/')
  const candidates=py?[base+'.py',base+'/__init__.py']:
   [base,...['.ts','.tsx','.js','.jsx','.mjs','.cjs','/index.ts','/index.tsx','/index.js'].map(ext=>base+ext)]
  if(!py&&base.endsWith('.js'))candidates.push(base.slice(0,-3)+'.ts')
  const target=candidates.find(p=>isSource(p)&&paths.has(p))
  if(target&&target!==path&&!edges.has(target))edges.set(target,line)
 }
 return [...edges]
}
export function changedPaths(previous,entries,invalid=new Set()){
 const changed=[],removed=[]
 for(const [path,stamp] of entries)if(isSource(path)&&(invalid.has(path)||previous.get(path)?.stamp!==stamp||previous.get(path)?.error))changed.push(path)
 for(const path of previous.keys())if(!entries.has(path))removed.push(path)
 return {changed,removed}
}

// Stable partitions keep small updates from rewriting the whole repository.
export function bucket(path){
 let value=0
 for(let i=0;i<path.length;i++)value=(value*31+path.charCodeAt(i))|0
 return value&63
}
