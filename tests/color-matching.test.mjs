import test from 'node:test';
import assert from 'node:assert/strict';
import { fillFromSource } from '../packages/core/source-autofill.mjs';
async function match(value,items) {
  const source={sourceKey:'p',variants:[{sku:'1',name:'款式 / S',sourceAttributes:[{name:'颜色',value}]}]};
  const result=await fillFromSource({attributes:[],variants:[{sku:'p-1',attributes:[]}]},source,
    [{id:10096,name:'商品颜色',dictionary_id:1,is_collection:true,is_required:true}],async()=>({result:items}));
  return result.draft.variants[0].attributes[0]?.values.map(v=>v.dictionary_value_id);
}
test('color matching prefers exact platform names before a similar basic color',async()=>{
  assert.deepEqual(await match('藏青色',[{id:1,value:'蓝色'},{id:2,value:'藏青色'}]),[2]);
  assert.deepEqual(await match('8003-藏青色【上衣+裙子】',[{id:1,value:'синий'}]),[1]);
  assert.deepEqual(await match('酒红色',[{id:3,value:'красный'}]),[3]);
  assert.deepEqual(await match('奶油白',[{id:4,value:'белый'}]),[4]);
});
test('multiple source colors map separately; style numbers alone are never a color',async()=>{
  assert.deepEqual(await match('黑白拼色',[{id:1,value:'黑色'},{id:2,value:'白色'}]),[1,2]);
  assert.equal(await match('8003【上衣+裙子】',[{id:1,value:'黑色'}]),undefined);
});
