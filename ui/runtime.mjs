// Each step comes from the same browser request. Source guesses stay outside replay.
export function runtimeSteps(row){
 const report=row.report
 const steps=[{title:row.method+' · '+row.page,detail:row.caller}]
 if(row.route)steps.push({title:row.route,detail:row.handler||'Route matched'})
 if(report){
  if(Number.isSafeInteger(report.received))steps.push({title:'Request body read by server',detail:report.received+' bytes'})
  for(const e of report.events)steps.push({title:e.kind+' · '+e.name,detail:e.ms+' ms · '+e.file+':'+e.line+' · '+e.info,event:e})
  if(report.limited)steps.push({title:'Trace truncated',detail:'Some calls were omitted'})
  steps.push({title:report.done?(report.complete?'Response complete':'Response interrupted'):'Streaming',detail:report.size+' bytes · '+report.chunks+' chunks'})
 }
 steps.push({title:row.status?'Browser · HTTP '+row.status:'Browser · request failed',detail:row.elapsed+' ms to browser callback'})
 if(row.consumer)steps.push({title:'Browser read · '+row.consumer,detail:row.outputType+' · '+row.readMs+' ms since request'})
 return steps
}
export function eventTarget(events,record){
 const matches=events.filter(n=>n.name===record.name&&n.line<=record.line)
 return matches.sort((a,b)=>b.line-a.line)[0]
}
