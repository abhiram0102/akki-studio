import React,{useState,useEffect,useRef} from 'react'
import {createPortal} from 'react-dom'
import {History,Plus,X,MessageCircle,ArrowUp,Trash2,Pin,Pencil} from 'lucide-react'
import {referenceAnswer,guide,helpPrompt,extend,listChats,saveChat,deleteChat} from './journey.mjs'
import {askModel} from './api.mjs'

export default function Guide({view,workspace,embedded=false}){
 const [page,go]=useState(''),[thread,set]=useState(null),[rows,list]=useState([]),[filter,search]=useState('')
 const [q,type]=useState(''),[error,fail]=useState(''),[busy,wait]=useState(false),[model,provider]=useState('')
 const abort=useRef(),bottom=useRef(),box=useRef()
 const turns=thread?.turns||[]
 const code=thread&&thread.scope!=='guide'
 function refresh(){
  try{list(listChats(localStorage))}catch{fail('Browser storage is unavailable. Chats cannot be saved.')}
 }
 function open(t=null){set(t);type('');fail('');go('chat')}
 function close(){abort.current?.abort();go('')}
 useEffect(()=>()=>abort.current?.abort(),[])
 useEffect(()=>{if(page==='chat'){bottom.current?.scrollIntoView({block:'nearest'});if(!busy)box.current?.focus()}},[thread,page,busy])
 function history(){search('');refresh();go('history')}
 function store(row){
  try{saveChat(localStorage,row);refresh()}catch{fail('Storage is full or blocked. This answer is only in this tab.')}
 }
 function offline(question){
  abort.current?.abort()
  const next=extend(thread,{question,answer:referenceAnswer(question,view.screen),view:view.screen},'guide','Studio help')
  set(next);store(next);type('');provider('')
 }
 async function send(text){
  const question=text.trim()
  if(!question||busy)return
  const c=new AbortController();abort.current=c
  wait(true);fail('');type(question)
  try{
   const answer=await askModel(helpPrompt(view,turns,question),c.signal,null,provider)
   if(!answer?.trim())throw Error('The model returned no answer.')
   if(c.signal.aborted)return
   const next=extend(thread,{question,answer,view:view.screen},'guide','Studio help')
   set(next);store(next);type('')
  }catch(e){if(!c.signal.aborted){fail(e.message+' Showing local documentation.');offline(question)}}
  finally{wait(false)}
 }
 function resume(){
  workspace.setSession(s=>({...s,mode:'Ask',chatId:thread.id,turns:turns.slice(-20),goal:'',result:null,events:[]}))
  close()
 }
 const choices=view.screen==='Home'?['How do I open my project?','Can I explore without changing files?']:['What can I do on this screen?','How do I trace a function?','How do I save my changes?']
 return <>
 <button type="button" className="helpLaunch" onClick={()=>{if(code)open();else go('chat')}}><MessageCircle size={15}/>{embedded?'Studio help':'Ask AI · Help'}</button>
 {embedded&&<button type="button" onClick={history}><History size={15}/>History</button>}
 {page&&createPortal(<aside className="guideDock" role="dialog" aria-label="Studio guide" onKeyDown={e=>{if(e.key==='Escape')close();e.stopPropagation()}}>
 <div className="guideTools"><strong>{page==='history'?'Chat history':code?'Project chat':'Studio help'}</strong>
 <button disabled={busy} onClick={()=>open()} aria-label="New chat"><Plus/>New</button>
 <button disabled={busy} onClick={page==='history'?()=>go('chat'):history}><History/>{page==='history'?'Back':'History'}</button>
 <button aria-label="Close guide chat" onClick={close}><X/></button></div>
 {page==='history'?<>
 <input type="search" aria-label="Search chats" placeholder="Search titles, questions and answers" value={filter} onChange={e=>search(e.target.value)}/>
 <div className="guideBody">
 {!rows.length&&<p>Your first completed chat will appear here.</p>}
 {rows.filter(r=>JSON.stringify([r.title,r.turns,r.label]).toLowerCase().includes(filter.toLowerCase())).map(r=><div className="threadRow" key={r.id}>
 <button onClick={()=>open(r)}>{r.title}<small>{r.label} · {new Date(r.time).toLocaleDateString()} · {r.turns.length} exchanges</small></button>
 <button aria-label={r.pinned?'Unpin':'Pin'} aria-pressed={!!r.pinned} onClick={()=>store({...r,pinned:!r.pinned})}><Pin/></button>
 <button aria-label="Rename chat" onClick={()=>{const title=prompt('Chat title',r.title)?.trim();if(title)store({...r,title:title.slice(0,120)})}}><Pencil/></button>
 <button aria-label="Delete chat" onClick={()=>{
 if(!confirm('Delete this conversation from this browser?'))return
 try{deleteChat(localStorage,r.id);if(thread?.id===r.id)set(null)
 if(workspace?.session?.chatId===r.id)workspace.setSession(s=>({...s,turns:[],chatId:null,result:null}))
 refresh()}catch{fail('Could not delete this chat.')}
 }}><Trash2/></button></div>)}
 </div></>:<>
 <small>{code?thread.label:view.screen+' · '+(model||'No code attached')}</small>
 <div className="guideBody" role="log">
 {!turns.length&&<><h2>Where do you want to start?</h2><p>Get directions for the screen you’re on. Only your question, recent help messages and view details go to the model.</p>
 {choices.map(t=><button className="suggest" key={t} disabled={busy} onClick={()=>send(t)}>{t}</button>)}</>}
 {turns.map((t,i)=><div key={i} className="guideTurn"><small>{t.view||'Question'}</small><strong>{t.question}</strong><div>{t.answer}</div></div>)}
 {busy&&<p role="status">Looking up your question… <button onClick={()=>offline(q)}>Use offline help now</button></p>}
 <div ref={bottom}/></div>
 {code?workspace?.space===thread.scope&&embedded?<button className="primary" onClick={resume}>Continue in Ask</button>:<p>Open this project’s Ask AI panel to continue. This transcript is read-only here.</p>:<>
 <details className="reference"><summary>Quick reference · available offline</summary>{guide.map(([name,body])=><details key={name}><summary>{name}</summary><p>{body}</p></details>)}</details>
 <textarea disabled={busy} ref={box} placeholder="How do I…?" value={q} maxLength={1800} aria-label="Ask about Studio" onChange={e=>type(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send(q)}}}/>
 </>}
 </>}
 {error&&<div role="alert">{error}</div>}
 <div className="guideTools"><small>History stays in this browser</small>{page==='chat'&&!code&&(busy?<button onClick={()=>abort.current?.abort()}>Stop</button>:<button className="primary" disabled={!q.trim()} onClick={()=>send(q)}><ArrowUp/>Send</button>)}</div>
 </aside>,document.body)}
 </>
}
