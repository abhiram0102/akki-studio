import test from 'node:test'
import assert from 'node:assert/strict'
import 'fake-indexeddb/auto'
import {dbAction,dragPositions} from './storage.mjs'

test('drag and reopen a graph with nested sources and binary files',async()=>{
 const id='one'
 const pos=dragPositions({},[{type:'position',id:'b',position:{x:50,y:45}}])
 const graph={positions:pos,wires:[{source:'a',target:'b'}],selected:['a','b'],parallel:true,custom:true}
 const layout=dragPositions({},[{type:'position',id:'node0',position:{x:-90,y:10}}],()=> 'src/')
 const item={id,files:{'src/test.py':'pass','data.bin':new Uint8Array([0,255])},input:'[5]',graph,layout}
 await dbAction('readwrite',store=>store.add(item))
 pos.b.x=120
 const saved=await dbAction('readonly',store=>store.get(id))
 assert.equal(saved.graph.positions.b.x,50)
 assert.equal(saved.layout['src/'].x,-90)
 assert.deepEqual(saved.graph.wires,graph.wires)
 assert.deepEqual(saved.files,item.files)
 assert.deepEqual(await dbAction('readonly',store=>store.getAllKeys()),[id])
})
