// Opt-in tracing. Never record headers, payloads, raw paths or query strings.
;(()=>{
 if(!globalThis.BroadcastChannel||!crypto.randomUUID||globalThis.studioRequests||!globalThis.location)return
 const channel=new BroadcastChannel('akki-studio-requests-v1')
 const original=globalThis.fetch
 const enabled=()=>{try{return Number(localStorage.getItem('studio.traceUntil'))>Date.now()}catch{return false}}
 const begin=(method,url)=>{
  if(!enabled())return
  const parsed=new URL(url,location.href)
  if(parsed.origin!==location.origin||!parsed.pathname.startsWith('/api/'))return
  const caller=(new Error().stack||'').split('\n').slice(3).map(s=>s.match(/([\w.$-]+\.(?:js|jsx|ts|tsx):\d+:\d+)/)?.[1]).find(Boolean)
  return {id:crypto.randomUUID(),method,caller:caller||'fetch',page:location.pathname.startsWith('/studio/')?'Studio':'Web app',start:performance.now()}
 }
 function finish(item,status,get){
  if(!item||!enabled())return
  const matched=get('X-Studio-Trace')===item.id
  const row={id:item.id,caller:item.caller,method:item.method,page:item.page,status,
   route:matched?get('X-Studio-Route'):null,handler:matched?get('X-Studio-Handler'):null,
   server:matched?Number(get('X-Studio-Ms')):null,elapsed:Math.round((performance.now()-item.start)*100)/100}
  channel.postMessage(row)
  const key=matched&&get('X-Studio-Report')
  if(key)readReport(key,row).catch(()=>{})
 }
 async function readReport(key,row){
  for(let i=0;i<120&&enabled();i++){
   const res=await original.call(globalThis,'/api/studio-runtime-report',{headers:{'X-Studio-Report':key},cache:'no-store'})
   if(res.status===404){await new Promise(resolve=>setTimeout(resolve,1000));continue}
   if(!res.ok)return
   const report=await res.json()
   if(!enabled())return
   channel.postMessage({...row,report})
   if(report.done)return
   await new Promise(resolve=>setTimeout(resolve,i<4?250:1000))
  }
 }
 globalThis.fetch=async function(input,options){
  const r=input instanceof Request?input:null
  const item=begin(options?.method||r?.method||'GET',r?.url||input)
  if(!item)return original.call(this,input,options)
  const headers=new Headers(options?.headers||r?.headers)
  headers.set('X-Studio-Trace',item.id)
  try{
   const res=await original.call(this,input,{...options,headers})
   finish(item,res.status,key=>res.headers.get(key))
   return res
  }catch(e){finish(item,0,()=>null);throw e}
 }
 globalThis.studioRequests=true
 if(!globalThis.XMLHttpRequest){channel.unref?.();return}
 const xhr=XMLHttpRequest.prototype,open=xhr.open,send=xhr.send
 const state=new WeakMap()
 xhr.open=function(method,url,...rest){state.set(this,{method,url});return open.call(this,method,url,...rest)}
 xhr.send=function(...args){
  const request=state.get(this)
  const item=request&&begin(request.method,request.url)
  if(item){
   this.setRequestHeader('X-Studio-Trace',item.id)
   this.addEventListener('loadend',()=>finish(item,this.status,k=>this.getResponseHeader(k)),{once:true})
  }
  return send.apply(this,args)
 }
})()
