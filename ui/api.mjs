export async function api(path,method,body,signal){
 const res=await fetch('/api/protected/'+path,{method,signal,headers:{'Content-Type':'application/json','X-Studio-Client':'1'},body:JSON.stringify(body)})
 if(!res.ok)throw Error((await res.json().catch(()=>({}))).detail||'Request failed')
 return res.json()
}
export async function gemma(goal,signal,onUsage){
 const response=await api('assistant','POST',{goal},signal)
 if(Number.isInteger(response.prompt_tokens))onUsage?.(response.prompt_tokens)
 return response.answer
}
