import test from 'node:test';
import assert from 'node:assert/strict';
import { fillFromSource } from '../packages/core/source-autofill.mjs';
import { preparePublication } from '../apps/server/publish-preparation.mjs';
const fields = [{id:31,name:'品牌',dictionary_id:7,is_required:true}, {id:9163,name:'性别',dictionary_id:8,is_required:true},
  {id:4295,name:'俄罗斯尺码',dictionary_id:9,is_required:true}, {id:10096,name:'商品颜色',dictionary_id:10,is_required:true},
  {id:8292,name:'合并至一张卡片',is_required:true}];
const source = {sourceKey:'123',sourceAttributes:[{name:'品牌',value:'TEST'},{name:'适用性别',value:'女'}],
  sizeCharts:[[['尺码','俄罗斯尺码'],['S','42'],['M','44']]], variants:[
    {sku:'a',name:'红色 / S',sourceAttributes:[{name:'颜色',value:'红色'},{name:'尺码',value:'S'}]},
    {sku:'b',name:'蓝色 / M',sourceAttributes:[{name:'颜色',value:'蓝色'},{name:'尺码',value:'M'}]}]};
const draft = {attributes:[],variants:source.variants.map(v=>({sku:`123-${v.sku}`,name:v.name,attributes:[]}))};
const lookup = async (field) => ({result:({31:[{id:1,value:'TEST'}],9163:[{id:2,value:'Женский'}],4295:[{id:3,value:'42'},{id:4,value:'44'}],10096:[{id:5,value:'красный'},{id:6,value:'синий'}]})[field.id]});
test('collected facts and explicit Russian size chart auto-fill per SKU using actual dictionary IDs', async()=>{
  const result = await fillFromSource(draft,source,fields,lookup);
  assert.equal(result.filled,10);
  const get=(i,id)=>result.draft.variants[i].attributes.find(a=>a.id===id).values[0];
  assert.equal(get(0,31).dictionary_value_id,1);
  assert.equal(get(0,9163).dictionary_value_id,2);
  assert.equal(get(0,4295).dictionary_value_id,3);
  assert.equal(get(1,4295).dictionary_value_id,4);
  assert.equal(get(0,10096).dictionary_value_id,5);
  assert.equal(get(1,10096).dictionary_value_id,6);
  assert.equal(get(0,8292).value,get(1,8292).value);
  assert.deepEqual(draft.variants[0].attributes,[]);
});
test('unknown brand, style codes and absent RU size mapping never become invented facts; manual fields survive',async()=>{
  const sparse=structuredClone(source); sparse.sizeCharts=[];
  sparse.sourceAttributes[0].value='UNKNOWN';
  sparse.sourceAttributes[1].value='未知';
  sparse.variants.forEach(v=>v.sourceAttributes[0].value='8003【套装】');
  const input=structuredClone(draft);
  input.variants[0].attributes=[{id:31,values:[{dictionary_value_id:77,value:'手动品牌'}]}];
  const result=await fillFromSource(input,sparse,fields,lookup);
  assert.equal(result.draft.variants[0].attributes.find(a=>a.id===31).values[0].dictionary_value_id,77);
  assert.equal(result.draft.variants[1].attributes.some(a=>a.id===31),false);
  assert.ok(result.draft.variants.every(v=>!v.attributes.some(a=>[4295,10096].includes(a.id))));
  assert.ok(result.unresolved.some(x=>x.id===4295));
});

test('publication preparation refuses concurrent draft edits before saving inferred fields',async()=>{
  let revision=1, saves=0;
  const current={...structuredClone(draft),id:'draft',revision:1,product_id:'source',storeId:'store',categoryId:100,typeId:101};
  const workspace={draft:()=>({...current,revision}), db:{prepare:()=>({get:()=>({id:'source',body:JSON.stringify(source)})})},
    metadata:async(_store,kind)=>{
      if(kind==='categories')return {result:[]};
      if(kind==='attributes')return {result:fields};
      revision=2; return {result:[{id:1,value:'TEST'}]};
    },saveDraft:()=>{saves++;}};
  await assert.rejects(preparePublication(workspace,'draft',{revision:1}),/草稿已更新/);
  assert.equal(saves,0);
});

test('unmatched or missing source brand uses platform no-brand ID while exact and manual brands take priority',async()=>{
  const lookupBrand=async()=>({result:[{id:1,value:'TEST'},{id:99,value:'Нет бренда'}]});
  const brandFields=[fields[0]];
  for(const brand of ['UNKNOWN','']) {
    const product=structuredClone(source); product.sourceAttributes=[{name:'品牌',value:brand}];
    const result=await fillFromSource(draft,product,brandFields,lookupBrand);
    assert.ok(result.draft.variants.every(v=>v.attributes[0]?.values[0].dictionary_value_id===99));
  }
  const exact=await fillFromSource(draft,source,brandFields,lookupBrand);
  assert.equal(exact.draft.variants[0].attributes[0].values[0].dictionary_value_id,1);
});

test('latest user chart replaces the earlier correction: 2XL is RU54',async()=>{
  const product=structuredClone(source); product.sizeCharts=[];
  product.variants=['S','M','L','XL','2XL'].map((size,i)=>({sku:String(i),name:`款式 / ${size}`,sourceAttributes:[{name:'尺码',value:size}]}));
  const input={attributes:[],variants:product.variants.map(v=>({sku:`123-${v.sku}`,name:v.name,attributes:[]}))};
  const result=await fillFromSource(input,product,[fields[2]],async()=>({result:[42,46,48,52,54,56].map(id=>({id,value:String(id)}))}));
  assert.deepEqual(result.draft.variants.map(v=>v.attributes[0]?.values[0].value),['42','46','48','52','54']);
});
