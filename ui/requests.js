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
  return row
 }
 async function readReport(key,row){
  for(let i=0;i<120&&enabled();i++){
   const res=await original.call(globalThis,new URL('/api/studio-runtime-report',location.origin),{headers:{'X-Studio-Report':key},cache:'no-store'})
   if(res.status===404){await new Promise(resolve=>setTimeout(resolve,1000));continue}
   if(!res.ok)return
   const report=await res.json()
   if(!enabled())return
   row.report=report;channel.postMessage(row)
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
   const row=finish(item,res.status,key=>res.headers.get(key))
   // Observe only reads made by the app. Never clone, buffer or serialize bodies.
   if(row&&Object.isExtensible(res))for(const method of ['json','text','blob','arrayBuffer','formData']){
    const read=res[method]
    if(typeof read!=='function')continue
    try{Object.defineProperty(res,method,{configurable:true,writable:true,value:async function(...args){
     const result=await read.apply(this,args)
     if(this===res&&enabled())try{
      row.consumer=method
      row.outputType=result===null?'null':Array.isArray(result)?'array':typeof result
      row.readMs=Math.round((performance.now()-item.start)*100)/100
      channel.postMessage(row)
     }catch{}
     return result
    }})}catch{}
   }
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
