const words = text => new Set(text.replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().match(/[\p{L}\d]{3,}/gu) || [])
const excluded = /(^|\/)(?:\.git|\.env[^/]*|\.ssh|node_modules|\.venv|secrets?[^/]*|credentials?[^/]*)(\/|$)|\.(key|pem|p12|pfx)$/i

// Traverse both incoming and outgoing calls. Keep the actual directed edge,
// even when we arrived at a node by walking backwards from its callee.
export function neighborhood(graph, root, question, wires = [], depth = 3) {
 const terms = words(question)
 const nodes = graph.nodes
 const extra = new Map()
 for (const {source,target} of wires) {
  for (const [id,other] of [[source,target],[target,source]]) {
   if (!extra.has(id)) extra.set(id,new Set())
   extra.get(id).add(other)
  }
 }
 const allowed = id => nodes.has(id) && !excluded.test(nodes.get(id).path)
 if (!allowed(root)) return []
 const visited = new Set([root])
 const queue = [{id:root, distance:0, via:null}]
 const score = id => [...words(id)].filter(t=>terms.has(t)).length
 for (const item of queue) {
  if (item.distance >= depth || queue.length >= 160) continue
  const n = nodes.get(item.id)
  const adjacent = [...new Set([...n.next,...n.prev,...(extra.get(item.id)||[])])]
   .filter(id=>!visited.has(id)&&allowed(id))
   .map(id=>({id,score:score(id)}))
   .sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id))
  for (const child of adjacent) {
   if (queue.length >= 160) break
   visited.add(child.id)
   const via = n.next.has(child.id) ? 'calls' : n.prev.has(child.id) ? 'called by' : 'custom wire'
   queue.push({...child,distance:item.distance+1,parent:item.id,via})
  }
 }
 // A high scoring distant match brings its intermediate path along.
 const byId = new Map(queue.map(item=>[item.id,item]))
 const ordered = new Map([[root,queue[0]]])
 for (const item of queue.slice(1).sort((a,b)=>b.score-a.score||a.distance-b.distance)) {
  const chain = []
  for (let cursor=item; !ordered.has(cursor.id); cursor=byId.get(cursor.parent)) chain.unshift(cursor)
  for (const entry of chain) ordered.set(entry.id,entry)
 }
 return [...ordered.values()]
}

export function graphPacket(graph,files,root,question,{wires=[],budget=2800,focus=root,depth=3}={}) {
 const rows = neighborhood(graph,root,question,wires,depth)
 const selected = []
 const ids = new Map()
 const sources = []
 const packet = () => {
  const paths=[...new Set(selected.map(entry=>graph.nodes.get(entry.id).path))]
  const nodes=selected.map(({id,line,edge})=>{
   const n=graph.nodes.get(id)
   return [paths.indexOf(n.path),n.qual,line,...(edge||[])]
  })
  return {paths,nodes,sources}
 }
 const size = () => JSON.stringify(packet()).length
 if (!Number.isInteger(budget)||budget<128) throw Error('Invalid graph budget')
 for (const row of rows) {
  if (selected.length>=Math.min(160,Math.max(12,Math.floor(budget/400)))) break
  const n = graph.nodes.get(row.id)
  if (row.parent && !ids.has(row.parent)) continue
  const entry = {id:n.id,line:n.line}
  if (row.parent) entry.edge=[ids.get(row.parent),row.via]
  selected.push(entry)
  if (size()>budget*0.53 && selected.length>1) {selected.pop();continue}
  if (size()>budget) throw Error('Selected identifier exceeds budget')
  ids.set(row.id,selected.length-1)
 }
 if (!ids.has(focus)) throw Error('Choose an available graph node')
 const priorities = [...new Set([focus,root,...rows.filter(r=>r.score>0||budget>=6000).map(r=>r.id)])]
 for (const id of priorities) {
  if (!ids.has(id)||sources.length>=Math.max(3,Math.floor(budget/1800))) continue
  const n=graph.nodes.get(id), value=files[n.path]
  if (typeof value!=='string') continue
  const code=value.slice(n.from,n.to)
  if (code.includes('PRIVATE KEY-----')) continue
  // Keep the return path as well as the signature when an excerpt is needed.
  const excerpt=count=>{
   if(count>=code.length)return code
   if(count<80)return code.slice(0,count)
   const head=Math.floor(count*0.48)
   const tail=code.slice(-(count-head))
   const line=n.line+code.slice(0,code.length-tail.length).split('\n').length-1
   return code.slice(0,head)+'\n... omitted ...\n[line '+line+' resumes] '+tail
  }
  const source={node:ids.get(id),code:'',partial:true}
  sources.push(source)
  let low=0,high=Math.min(code.length,Math.max(0,budget-size()))
  while (low<high) {
   const mid=Math.ceil((low+high)/2)
   source.code=excerpt(mid)
   if(size()<=budget)low=mid
   else high=mid-1
  }
  source.code=excerpt(low)
  if (!low) sources.pop()
  else if(low===code.length) delete source.partial
 }
 return packet()
}
export function nodeId(packet,i){
 const row=packet.nodes[i]
 if(row)return packet.paths[row[0]]+':'+row[1]
}
