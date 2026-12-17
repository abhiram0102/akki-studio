import test from 'node:test'
import assert from 'node:assert/strict'
import {analyze,dependencies,flatten,renamePlan,readRepo,pack,validate,encodeProject} from './repository.mjs'

export const fixture={
 'metrics/__init__.py':'',
 'metrics/scale.py':"from pathlib import Path\n\ndef scale(state):\n    factor = Path('assets/scale.bin').read_bytes()[1]\n    return {'value': state['n'] * factor}\n",
 'metrics/report.py':"from .scale import scale\n\ndef report(state):\n    return {'total': state['value']+1}\n\ndef full(state):\n    return report(scale(state))\n",
 'assets/scale.bin':new Uint8Array([0,7,255,90]),
 'test_calc.py':"from metrics.report import full\n\ndef test_total():\n    assert full({'n':6}) == {'total':43}\n",
 'web/summary.ts':"export function format(amount: number) {return String(amount)}"
}
test('ZIP preserves folders and bytes',async()=>{
 const archive=pack(fixture)
 const result=await readRepo([{name:'project.zip',size:archive.length,arrayBuffer:async()=>archive.buffer.slice(archive.byteOffset,archive.byteOffset+archive.byteLength)}])
 assert.deepEqual({...result},fixture)
 assert.equal(encodeProject(result).binary['assets/scale.bin'],'AAf/Wg==')
})
test('relative import and direct calls rename together',()=>{
 const index=Object.fromEntries(Object.entries(fixture).map(([p,t])=>[p,dependencies(analyze(p,t),fixture)]))
 const fn=index['metrics/scale.py'].children.find(n=>n.kind==='function')
 const plan=renamePlan(index,fixture,fn,'convert')
 assert.match(plan['metrics/scale.py'],/def convert/)
 assert.match(plan['metrics/report.py'],/from \.scale import convert/)
 assert.match(plan['metrics/report.py'],/report\(convert\(state\)\)/)
 assert.ok(flatten(index['web/summary.ts']).some(n=>n.kind==='call'&&n.name==='String'))
})
test('reject unsafe paths',()=>{
 for(const path of ['../app.py','/etc/hosts','a\\b','a/../b','C:/a','__proto__'])assert.throws(()=>validate(path))
})
