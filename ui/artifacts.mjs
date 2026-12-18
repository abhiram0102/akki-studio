import profiles,{guides} from '#profiles'
import {team} from './team.mjs'
import {createPatch} from 'diff'

export const library=Object.freeze(guides)
export function matchGuides(query){
 const text=' '+query.toLowerCase().replace(/[^a-z0-9]+/g,' ')+' '
 return Object.entries(library).map(([id,body])=>{
  const [head,checks]=body.split('## Checks')
  const topics=head.split('## Topics')[1].trim().toLowerCase().split(',')
  return {id,checks:checks.trim(),score:topics.filter(t=>text.includes(' '+t+' ')).length}
 }).filter(g=>g.score>0).sort((a,b)=>b.score-a.score).slice(0,2)
}
export const manuals=Object.freeze(profiles)
export function customize(name,body,overrides={}){
 if(!Object.hasOwn(manuals,name)||typeof body!=='string'||body.length>3500)throw Error('Select a known role and provide up to 3500 characters.')
 body=body.replace(/\r\n/g,'\n')
 const sections=body.trim().split(/^## /m).slice(1)
 if(sections.length!==3||['Mission','Review','Handoff'].some((key,i)=>!sections[i].startsWith(key+'\n')||!sections[i].slice(key.length).trim()))throw Error('Keep the Mission, Review and Handoff headings and write each section.')
 return {...overrides,[name]:body.trim()}
}
const terms=s=>new Set(s.toLowerCase().match(/[a-z0-9_]{4,}/g)||[])

export function selectContext(run){
 const role=run.active||'supervisor'
 const profile=run.manuals?.[role]||manuals[role]
 const query=terms([run.goal,run.target,run.issue,run.agents?.[role]?.goal].join(' '))
 const sections=profile.split(/^## /m).slice(1)
 const instruction=sections.filter(s=>s.startsWith('Mission')||s.startsWith(run.issue||role==='reviewer'||role==='architect'?'Review':'Handoff')).join('\n')
 const linked=run.blueprint?.files.find(f=>f.path===run.target)?.needs||[]
 const relevant=(run.records||[]).map((e,i)=>{
  const overlap=[...terms(e.summary)].filter(t=>query.has(t)).length
  return {e,score:overlap+Number(e.actor===role)*3+(e.path&&e.path===run.target?7:linked.includes(e.path)?4:0)+i/1000}
 }).filter(x=>x.score>=3).sort((a,b)=>b.score-a.score).slice(0,2).map(({e})=>e)
 const selected=['architect','supervisor','reviewer','math','research','operations'].includes(role)?
  matchGuides([run.goal,run.plan,run.agents?.[role]?.goal,run.issue].join(' ')):matchGuides(run.agents?.[role]?.goal||'').slice(0,1)
 const context=['# '+role,instruction,...selected.map(g=>g.checks),...relevant.map(e=>'Evidence r'+e.revision+' '+e.actor+' '+e.path+' '+e.summary.slice(0,190))].join('\n')
 return {role,context,guides:selected.map(g=>g.id),refs:relevant.map(e=>e.id)}
}

export function remember(run,event){
 if(!event||!['write','pytest','diagnose','inspect source','check homepage','trace failures','report','lookup','calculate','sql','release','preview','plan','contract review','source audit','requirements'].includes(event.tool))return run
 const revision=run.revision||0
 const actor=event.actor||'supervisor'
 const records=run.records||[]
 const summary=event.tool+' '+(event.failed?'failed ':'')+String(event.result||'').replace(/\s+/g,' ').slice(0,520)
 const item={actor,revision,path:event.path||'',summary,id:(records.at(-1)?.id||0)+1,failed:!!event.failed,tool:event.tool}
 return {...run,records:[...records,item].slice(-150)}
}

export function documents(run,files={}){
 const docs={}
 const plan=run.blueprint
 const add=(name,lines)=>{docs[name+'.md']=lines.join('\n\n')+'\n'}
 add('PROJECT',['# Project',run.specification||run.goal,...(run.digests||[]),run.plan||'',run.model||'Model pending','Revision '+run.revision+' / '+run.calls+' calls / '+run.chars+' prompt characters',run.report||''])
 if(plan){
  add('CONTRACT',['# Interface contract',plan.contract,'## Planned files',...plan.files.map(f=>'### '+f.path+' / '+f.owner+'\n'+f.purpose+'\nDepends on '+(f.needs.join(', ')||'no declared files')),'## Design questions',...plan.questions,'## Optional features',...plan.ideas])
  add('ACCEPTANCE',['# Acceptance evidence',...(run.results||plan.journeys||[]).map(j=>'## '+j.test+' / '+(j.status||'pending')+'\n'+j.outcome)])
 }
 for(const [key,agent] of Object.entries(run.agents||{})){
  if(!Object.hasOwn(team,key))continue
  add('agents/'+key,['# '+key,agent.goal,'Available role tools (further restricted by mode)\n'+team[key].tools.join(', '),
   '## Assignments',...agent.reports.map(e=>'Revision '+e.revision+' / '+e.goal+'\n'+e.report),
   '## Owned files',...(plan?.files||[]).filter(f=>f.owner===key).map(f=>f.path+' / '+f.purpose),
   '## Evidence',...(run.records||[]).filter(e=>e.actor===key).map(e=>'#'+e.id+' / '+e.path+' '+e.summary)])
 }
 add('DECISIONS',['# Decisions',...(run.events||[]).filter(e=>['user','clarify','restore','plan'].includes(e.tool)).map(e=>'## '+e.tool+'\n'+e.result)])
 add('REVIEW',['# Review and repair history',...(run.records||[]).map(e=>'#'+e.id+' / r'+e.revision+' / '+e.actor+' / '+e.path+' '+e.summary)])
 add('AUDIT',['# Contract and source review',...(run.events||[]).filter(e=>['contract review','source audit'].includes(e.tool)).map(e=>'## '+e.tool+' / '+(e.path||'requirements')+' / '+(e.failed?'finding':'checked')+'\n'+e.result)])
 add('CHECKS',['# Execution results',...(run.events||[]).filter(e=>['pytest','check homepage','inspect source','trace failures','preview'].includes(e.tool)).map(e=>'## '+e.tool+' / '+(e.failed?'failed':'observed')+'\n'+e.result)])
 add('USAGE',['# Retrieval and cost',...(run.usage||[]).map(e=>'Call '+e.call+' / '+e.actor+' / '+(e.path||'')+' / '+e.chars+' prompt characters / '+(e.tokens??'unreported')+' input tokens / guides '+(e.guides?.join(', ')||'none')+' / records '+(e.refs?.join(', ')||'none'))])
 add('RELEASE',['# Release',run.verified?'Passing suite on this revision':'No current verification',JSON.stringify(run.release||{}),run.preview?'Observed local preview on port '+run.preview.port+'\nStop with docker stop '+run.preview.name:'No recorded launch'])
 for(const [path,source] of Object.entries(run.staged||{})){
  add('changes/'+path,['# '+path,'\x60\x60\x60diff\n'+createPatch(path,typeof files[path]==='string'?files[path]:'',source)+'\x60\x60\x60'])
 }
 return docs
}
