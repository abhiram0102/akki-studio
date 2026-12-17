import {connections} from './connections.mjs'


export function sourceFlow(files,index){
 const records=new Map(), scopes=new Map(), owners=new Map(), byKey=new Map()
 function collect(node,scope){
  if(node.kind==='function'){
   const record={node,scope,calls:[],incoming:[],outputs:[],unknown:[]}
   records.set(node,record)
   byKey.set(node.path+':'+node.from,record)
   if(!scopes.has(scope))scopes.set(scope,new Map())
   const names=scopes.get(scope)
   names.set(node.name,names.has(node.name)?null:record)
   scope=node
  }else if(node.kind==='class')scope=node
  if(node.kind==='call')owners.set(node,scope)
  if(['return','yield'].includes(node.kind))records.get(scope)?.outputs.push(node)
  for(const child of node.children)collect(child,scope)
 }
 for(const root of Object.values(index))collect(root,root)
 function connect(caller,callee,site,label){
  const edge={caller,callee,site,label}
  caller?.calls.push(edge)
  callee.incoming.push(edge)
  return edge
 }
 for(const [site,owner] of owners){
  const caller=records.get(owner)
  if(!caller)continue
  let dest
  if(site.callback){
   dest=scopes.get(index[site.callback.target])?.get(site.callback.symbol)
  }else if(site.target!==site.path){
   dest=scopes.get(index[site.target])?.get(site.symbol)
  }else if(!site.name.includes('.')){
   for(let scope=owner;scope;scope=records.get(scope)?.scope){
    const table=scopes.get(scope)
    if(table?.has(site.name)){dest=table.get(site.name);break}
   }
  }else if(/^(self|cls)\.\w+$/.test(site.name)&&caller.scope.kind==='class'){
   dest=scopes.get(caller.scope)?.get(site.symbol)
  }
  if(dest)connect(caller,dest,site,site.callback?'thread pool':'call')
  else caller.unknown.push(site)
 }
 const routes=[]
 for(const link of connections(files,index)){
  if(link.type!=='route match')continue
  const root=index[link.to],i=root.children.indexOf(link.dest)
  if(i<0)continue
  const handler=root.children.slice(i+1).find(n=>n.kind!=='decorator')
  const target=records.get(handler)
  if(!target)continue
  const caller=records.get(owners.get(link.node))
  routes.push(connect(caller,target,link.node,link.detail))
 }
 return {records,byKey,routes}
}
