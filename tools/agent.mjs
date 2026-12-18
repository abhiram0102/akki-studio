import {readFileSync,writeFileSync,existsSync,renameSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {work,startRun,eligible} from '../ui/harness.mjs'
import {assignment} from '../ui/team.mjs'
import {readRepo} from '../ui/repository.mjs'

const {values:args}=parseArgs({options:{
  goal:{type:'string'},checkpoint:{type:'string'},project:{type:'string'},role:{type:'string'},
  model:{type:'string'},port:{type:'string',default:'8787'},stage:{type:'string'},budget:{type:'string',default:'32'},
  online:{type:'boolean'},plan:{type:'boolean'},solo:{type:'boolean'}
}})
const state=args.checkpoint
const budget=Number(args.budget)
if(!state||!args.model||!/^\d{1,5}$/.test(args.port)||!Number.isInteger(budget)||budget<1||budget>100)throw Error('Provide --checkpoint, --model and an optional --budget 1–100.')
let job,files
if(existsSync(state)){
 const saved=JSON.parse(readFileSync(state,'utf8'))
 if(saved.format!=='studio-team-v1'||args.project)throw Error('Use a new checkpoint path for a different project.')
 ;({job,files}=saved)
 if(args.goal){
  if(args.goal.length>2500)throw Error('Shorten the request')
  job={...job,verified:false,events:[...job.events,{tool:'user',result:args.goal}]}
 }
}else{
 files=args.project?await readRepo([new File([readFileSync(args.project)],'project.zip')]):{'main.py':''}
 if(Object.values(files).some(v=>typeof v!=='string'))throw Error('Use a text-only ZIP for command line sessions.')
 job=startRun(args.plan?'Plan':'Build',args.goal||'',Object.keys(files)[0])
}
if(args.role)job=assignment(job,args.role,args.goal||job.goal)
if(args.solo&&!job.active)throw Error('Choose --role or resume an active specialist.')
if(args.stage&&(!/^studio-[a-z0-9-]{1,44}$/.test(args.stage)||job.mode!=='Build'))throw Error('Use a studio- prefixed staging name in Build mode')
function save(run){
 const next=state+'.new'
 writeFileSync(next,JSON.stringify({format:'studio-team-v1',files,job:run}),{mode:0o600})
 renameSync(next,state)
 const e=run.events.at(-1)
 console.log(run.calls,run.status,run.active||'supervisor',e?.tool||'',e?.path||'',e?.failed?'incomplete':'')
}
const post=endpoint=>async(body,signal)=>{
 const response=await fetch('http://127.0.0.1:'+args.port+'/api/protected/'+endpoint,{
  method:'POST',signal,headers:{'Content-Type':'application/json','X-Studio-Client':'1'},body:JSON.stringify(body)})
 const data=await response.json()
 if(!response.ok)throw Error(JSON.stringify(data.detail))
 if(endpoint==='assistant'&&data.model!==args.model)throw Error('Unexpected model response')
 return data
}
const result=await work(job,files,{budget,model:post('assistant'),execute:post('python-studio'),
 lookup:args.online?post('reference'):undefined,save,untilReport:args.solo})
console.log(result.report||result.briefs?.at(-1)?.report||result.events.at(-1)?.result)
if(result.status==='review'&&result.verified&&result.release){
 const bundle=state+'.release.json'
 const selected=Object.fromEntries(Object.entries({...files,...result.staged}).filter(([p,v])=>eligible(p,v)))
 writeFileSync(bundle,JSON.stringify({...result.release,files:selected}),{mode:0o600})
 console.log('Local release:',bundle)
 if(args.stage)execFileSync('python',[fileURLToPath(new URL('./stage.py',import.meta.url)),bundle,'--name',args.stage],{stdio:'inherit'})
}else if(args.stage)throw Error('Staging requires a reviewed release proposal and a passing suite.')
