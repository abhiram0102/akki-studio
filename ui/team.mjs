const inspect=['graph','search','read','note','report']
function role(mission,...tools){return {mission,tools:[...inspect,...tools,...(tools.includes('write')?['patch']:[])]}}

export const team={
 architect:role('Define requirements, architecture, interfaces, invariants, risks and measurable acceptance criteria.','calculate'),
 research:role('Consult primary documentation. Cite the exact URLs returned by lookup and identify uncertainty. Never invent citations.','lookup'),
 math:role('Derive numerical bounds, complexity and capacity with units. Check assumptions using arithmetic.','calculate'),
 developer:role('Implement cross-cutting application behavior and integrate specialists’ work.','write','run','pytest'),
 database:role('Implement persistent storage, constraints, migrations and transactional integrity. Test concurrency assumptions.','write','sql','pytest','run'),
 backend:role('Implement the real service, request validation, authorization and storage integration.','write','run','pytest'),
 frontend:role('Implement accessible, responsive UI and actual API requests. Handle loading, error and empty states.','write','inspectUI'),
 tester:role('Write independent regression and integration tests. Exercise real boundaries and failure paths. Never alter the implementation.','write','pytest','run'),
 reviewer:role('Inspect correctness, privacy, security, and test strength. Cite paths and unresolved defects.','inspectUI','pytest'),
 operations:role('Check operational readiness, persistence, dependencies, scaling bottlenecks, capacity, health and rollback.','calculate','run','pytest'),
 deployment:role('Choose the importable WSGI entry and safe replica count for a local release. Verify the health path. Never claim an unobserved deployment.','release','calculate','pytest'),
}
export const roster=Object.keys(team)
export function permissions(r,all){
 if(!r.active)return all
 return all.filter(t=>team[r.active].tools.includes(t))
}
export function assignment(r,name,goal){
 if(!Object.hasOwn(team,name)||!goal.trim()||goal.length>1500||r.active)throw Error('Choose a specialist and a focused goal of up to 1500 characters.')
 const prior=r.agents?.[name]
 const agent={goal,notes:prior?.notes||[],reports:prior?.reports||[],chars:prior?.chars||0,calls:prior?.calls||0,spent:0,limit:9,turns:[],status:'working'}
 return {...r,agents:{...r.agents,[name]:agent},active:name}
}
export function updateAgent(r,patch){
 const name=r.active
 return {...r,agents:{...r.agents,[name]:{...r.agents[name],...patch}}}
}
export function handBack(r,report,incomplete=false){
 const name=r.active,agent=r.agents[name]
 const summary={goal:agent.goal,report:report.slice(0,1600),revision:r.revision||0,incomplete}
 const next=updateAgent(r,{status:incomplete?'budget reached':'reported',reports:[...agent.reports,summary].slice(-4)})
 return {...next,active:null,briefs:[...(r.briefs||[]),{name,...summary}].slice(-15)}
}
export function recall(r){
 const a=r.agents?.[r.active]
 const terms=new Set((r.goal+' '+(a?.goal||'')+' '+r.focus).toLowerCase().match(/[a-z0-9_]{4,}/g))
 const ranked=(r.briefs||[]).map((b,i)=>({b,rank:i/15+[...terms].filter(t=>(b.goal+' '+b.report).toLowerCase().includes(t)).length}))
 ranked.sort((x,y)=>y.rank-x.rank)
 return {revision:r.revision||0,notes:a?.notes,prior:a?.reports.slice(-1).map(b=>b.report.slice(0,380)),
  shared:ranked.slice(0,3).map(({b})=>[b.name,b.revision,b.incomplete?'partial':'report',b.report.slice(0,b.name==='architect'?1100:500)])}
}
export function persistentMemory(run){
 if(!run)return {}
 const agents=Object.fromEntries(Object.entries(run.agents||{}).map(([name,a])=>[name,{...a,status:'idle',turns:[],spent:0}]))
 return {agents,briefs:run.briefs||[],revision:run.revision||0}
}
export function manifests(r){
 return (r.events||[]).filter(e=>!e.failed&&e.tool==='write').map(e=>[e.actor,e.path]).slice(-12)
}
export function releaseSpec(path,text,files){
 path=path.replace(/\.py:/,':')
 const match=path.match(/^([A-Za-z_]\w*):([A-Za-z_]\w*)$/)
 if(!match||!Object.hasOwn(files,match[1]+'.py'))throw Error('Use module:callable from a top-level Python file')
 const {health,replicas}=JSON.parse(text)
 if(typeof health!=='string'||!/^\/[a-zA-Z0-9_/-]*$/.test(health)||!Number.isInteger(replicas)||replicas<1||replicas>4)throw Error('Use text=JSON.stringify({health:localPath,replicas:workerCount}), e.g. {"health":"/health","replicas":2}. Require a local path and integer 1-4.')
 return {entry:path,health,replicas}
}
export function specialistPrompt(r){
 const a=r.agents?.[r.active]
 if(!a)return 'Coordinate the work. Delegate substantive goals to specialists as needed via consult: path=role name, text=goal and interfaces. Roles: '+roster.join(', ')+'. Choose based on requirements, do not follow a fixed order. Review reports and ensure integration. You alone may finish.'
 return 'You are the '+r.active+' specialist. '+team[r.active].mission+' Your assignment: '+a.goal+' You have '+(a.limit-a.spent)+' calls left. Work only on this goal. Use report with a specific summary of your findings, files and any blocking defects when YOUR assignment is complete. Do not repeat earlier work. Other agents handle the rest. Use note with text for durable facts.'
}
