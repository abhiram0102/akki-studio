// Character limits are transport bounds, not tokenizer estimates.
export const maxBrief=160000
export function sections(text,size=14000){
 if(!Number.isSafeInteger(size)||size<2)throw Error('Section size must be at least two characters.')
 const result=[]
 let start=0
 while(start<text.length){
  let end=Math.min(text.length,start+size)
  if(end<text.length){
   const newline=start+text.slice(start,end).lastIndexOf('\n')
   if(newline>start+size*.7)end=newline+1
   if(/[\uD800-\uDBFF]/.test(text[end-1]))end--
  }
  result.push(text.slice(start,end))
  start=end
 }
 return result
}
const terms=s=>new Set(s.toLowerCase().match(/[\p{L}\d_]{3,}/gu)||[])
export function workingContext(r,files,index,room){
 const target=r.target||r.focus?.split(':')[0]
 const f=r.blueprint?.files.find(x=>x.path===target)
 const query=terms([target,f?.purpose,r.issue,r.agents?.[r.active]?.goal].join(' '))
 const score=text=>[...terms(text)].reduce((n,t)=>n+Number(query.has(t)),0)
 const candidates=new Map()
 function add(path,rank){
  if(path===r.reviewPath||!Object.hasOwn(files,path)||!files[path]||candidates.has(path))return
  candidates.set(path,{path,rank:rank+Math.min(score(path),4),text:files[path]})
 }
 if(target&&!r.staged[target]&&r.active!=='reviewer'&&!(r.events?.at(-1)?.tool==='read'&&r.events.at(-1).path===target))add(target,20)
 for(const path of f?.needs||[])add(path,14)
 for(const edge of index.edges){
  if(edge.from===target)add(edge.to,10)
  if(edge.to===target)add(edge.from,9)
 }
 for(const other of r.blueprint?.files||[])if(other.needs.includes(target))add(other.path,8)
 if(r.active==='tester'||r.active==='reviewer')for(const path of Object.keys(r.staged))add(path,5)
 const chunks=[]
 if(r.specification){
  const ranked=sections(r.specification,1800).map((text,i)=>({text,path:'Requirement excerpt '+(i+1),rank:score(text)})).sort((a,b)=>b.rank-a.rank)
  chunks.push(...ranked.slice(0,2))
 }
 chunks.push(...[...candidates.values()].sort((a,b)=>b.rank-a.rank))
 let content=''
 const refs=[]
 for(const {path,text} of chunks){
  const header='\n--- '+path+' ---\n'
  const remaining=room-content.length-header.length
  if(remaining<300)break
  const size=Math.min(remaining,Math.max(3500,Math.floor(room*.6)))
  let value=text
  if(value.length>size){
   const parts=sections(value,Math.floor(size/2)-40)
   const best=parts.map((part,i)=>({part,i,rank:score(part)})).sort((a,b)=>b.rank-a.rank).slice(0,2).sort((a,b)=>a.i-b.i)
   value='[partial]\n'+best.map(b=>b.part).join('\n… omitted …\n')
  }
  content+=header+value
  refs.push({path,chars:value.length,partial:value!==text})
 }
 return {content,refs}
}

export function inspectVerdict(raw,files){
 const result=JSON.parse(raw.trim().replace(/^\x60{3}(json)?\s*|\s*\x60{3}$/g,''))
 if(!Array.isArray(result.defects)||typeof result.checked!=='string'||!result.checked.trim())throw Error('Reviewer must describe the behavior checked and list defects.')
 for(const d of result.defects){
  if(!Object.hasOwn(files,d.path)||!d.quote?.trim()||!files[d.path].includes(d.quote)||!d.failure?.trim()||!d.fix?.trim())throw Error('Review finding needs a verbatim source quote, concrete failure and correction.')
 }
 return result
}

// Keep the last exchange and rank older same-focus turns by relevance.
export function recallTurns(turns,question,room){
 const query=terms(question)
 const ranked=turns.map(({question,answer},i)=>{
  const overlap=[...terms(question+' '+answer)].filter(t=>query.has(t)).length
  return {i,question,answer,score:i===turns.length-1?Infinity:overlap+i/turns.length}
 }).sort((a,b)=>b.score-a.score)
 const selected=[]
 let left=room-2
 for(const {i,question,answer} of ranked){
  if(left<120)break
  const pair=[question.slice(0,Math.min(2000,Math.floor(left/3))),answer.slice(0,Math.min(5000,Math.floor(left*.6)))]
  const size=JSON.stringify(pair).length+1
  if(size<=left){selected.push({i,pair});left-=size}
 }
 return JSON.stringify(selected.sort((a,b)=>a.i-b.i).map(x=>x.pair))
}
