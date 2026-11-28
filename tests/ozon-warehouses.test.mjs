import test from 'node:test';
import assert from 'node:assert/strict';
import {OzonAdapter} from '../packages/platforms/ozon.mjs';
test('warehouse v2 follows cursors and keeps the workspace result contract',async()=>{
  const calls=[];
  const adapter=new OzonAdapter({transport:async(url,init)=>{
    calls.push({url,body:JSON.parse(init.body)});
    return Response.json(calls.length===1?{warehouses:[{warehouse_id:1,name:'One'}],has_next:true,cursor:'next'}:{warehouses:[{warehouse_id:2,name:'Two'}],has_next:false,cursor:''});
  }});
  const result=await adapter.warehouses();
  assert.deepEqual(result.result.map(w=>w.warehouse_id),[1,2]);
  assert.ok(calls.every(c=>c.url.endsWith('/v2/warehouse/list')));
  assert.equal(calls[1].body.cursor,'next');
  assert.equal(calls[0].body.limit,100);
});
test('invalid warehouse pages and repeated cursors cannot produce a partial selectable list',async()=>{
  for(const response of [{result:[]},{warehouses:[],has_next:true,cursor:''},{warehouses:[],has_next:true,cursor:'same'}]){
    const adapter=new OzonAdapter({transport:async()=>Response.json(response)});
    await assert.rejects(adapter.warehouses(),/仓库/);
  }
});
