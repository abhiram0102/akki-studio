// Record runner events independently of the project's console output.
const {writeSync} = require('node:fs')
const {relative} = require('node:path')
module.exports = async function* report(events){
 const cases=Object.create(null)
 let excluded=0
 for await(const {type,data} of events){
  if(type!=='test:pass'&&type!=='test:fail')continue
  const file=relative(process.cwd(),data.file||'.')
  const key=file+'::'+data.name
  const passed=type==='test:pass'&&!data.skip&&!data.todo
  if(data.skip||data.todo||Object.hasOwn(cases,key))excluded++
  cases[key]=passed?'passed':'incomplete'
  yield (passed?'PASS ':'FAIL ')+key+'\n'
  if(data.details?.error)yield String(data.details.error.cause?.stack||data.details.error)+'\n'
 }
 const ids=Object.keys(cases)
 const count=ids.filter(k=>cases[k]==='passed').length
 writeSync(Number(process.env.STUDIO_RESULTS),JSON.stringify({cases,excluded}))
 yield count+' of '+ids.length+' Node checks passed, '+excluded+' excluded or duplicate\n'
}
