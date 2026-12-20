import {validate} from './repository.mjs'
import {eligible} from './eligible.mjs'

// Git fast-import counts bytes, not UTF-16 code units. Never interpolate source
// into the command stream without a length-prefixed data record.
export function gitStream(files,changes,{name,email,message},now=Date.now()){
 const encoder=new TextEncoder()
 const data=s=>'data '+encoder.encode(s).length+'\n'+s+'\n'
 if(!name.trim()||!/^\S+@\S+$/.test(email)||/[<>\x00-\x1f]/.test(name+email)||!message.trim())throw Error('Supply a valid author, email and commit subject.')
 const branch='refs/heads/studio/review-'+now
 const author='committer '+name.trim()+' <'+email+'> '+Math.floor(now/1000)+' +0000\n'
 const commit=(subject,entries,mark)=>'commit '+branch+'\nmark :'+mark+'\n'+author+data(subject.trim()+'\n')+
  (mark===2?'from :1\n':'')+Object.entries(entries).map(([path,body])=>{
   validate(path)
   if(!eligible(path,body)||path.split('/').some(p=>/[. ]$/.test(p)||/^\.git/i.test(p)&&!['.gitignore','.gitattributes'].includes(p)))throw Error('Unsafe Git path or source: '+path)
   return 'M 100644 inline '+JSON.stringify(path)+'\n'+data(body)
  }).join('')+'\n'
 const source=Object.fromEntries(Object.entries(files).filter(([p,v])=>eligible(p,v)))
 return commit('Import project sources',source,1)+commit(message,changes,2)+'done\n'
}
