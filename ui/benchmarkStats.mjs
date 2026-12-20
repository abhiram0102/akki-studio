export function usage(rows){
 const calls=rows.flatMap(r=>r.calls)
 const total=field=>calls.length&&rows.every(r=>r.calls.length)&&calls.every(c=>Number.isSafeInteger(c[field])&&c[field]>=0)
  ?calls.reduce((sum,c)=>sum+c[field],0):null
 const input=total('tokens'),output=total('completion_tokens')
 return {input,output,total:input===null||output===null?null:input+output,calls:calls.length}
}

// Compare completed pairs only, so alternation cannot bias the running total.
export function paired(rows){
 const arms=['single','team'].map(arm=>new Map(rows.filter(r=>r.arm===arm).map(r=>[JSON.stringify([r.source,r.module,r.case]),r])))
 const keys=[...arms[0].keys()].filter(k=>arms[1].has(k))
 const [single,team]=arms.map(m=>usage(keys.map(k=>m.get(k))))
 const delta=key=>single[key]&&team[key]!=null?100*(team[key]-single[key])/single[key]:null
 return {count:keys.length,input:delta('input'),total:delta('total')}
}
