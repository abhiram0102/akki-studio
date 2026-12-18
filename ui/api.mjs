export async function api(path,method,body,signal){
 if(path==='assistant'&&body?.goal)body={...body,goal:body.goal.replace(/[\uD800-\uDFFF]/gu,c=>'\\u'+c.charCodeAt(0).toString(16))}
 const res=await fetch('/api/protected/'+path,{method,signal,headers:{'Content-Type':'application/json','X-Studio-Client':'1'},body:JSON.stringify(body)})
 if(!res.ok)throw Error((await res.json().catch(()=>({}))).detail||'Request failed')
 return res.json()
}
export async function askModel(goal,signal,onUsage,onModel){
 const response=await api('assistant','POST',{goal},signal)
 if(response.model)onModel?.(response.model)
 if(Number.isInteger(response.prompt_tokens))onUsage?.(response.prompt_tokens)
 return response.answer
}
