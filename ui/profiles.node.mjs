import {readFileSync,readdirSync} from 'node:fs'
const dir=new URL('./agents/',import.meta.url)
export default Object.fromEntries(readdirSync(dir).filter(p=>p.endsWith('.md')).map(p=>[p.slice(0,-3),readFileSync(new URL(p,dir),'utf8')]))
const guideDir=new URL('./guides/',import.meta.url)
export const guides=Object.fromEntries(readdirSync(guideDir).filter(p=>p.endsWith('.md')).map(p=>[p.slice(0,-3),readFileSync(new URL(p,guideDir),'utf8')]))
