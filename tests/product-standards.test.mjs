import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultStandards,standardValues,validateStandards} from '../packages/core/product-standards.mjs';
import {readStandards,saveStandards} from '../apps/server/standards.mjs';
import {fillFromSource} from '../packages/core/source-autofill.mjs';
import {toOzonItems} from '../packages/platforms/ozon.mjs';
test('variant photos stay with their SKU and other style thumbnails are excluded from its gallery',()=>{
  const items=toOzonItems({images:['https://x.test/red.jpg','https://x.test/blue.jpg','https://x.test/common.jpg'],variants:[{sku:'red',image:'https://x.test/red.jpg',price:100},{sku:'blue',image:'https://x.test/blue.jpg',price:120}]});
  assert.deepEqual(items[0].images,['https://x.test/red.jpg','https://x.test/common.jpg']);
  assert.deepEqual(items[1].images,['https://x.test/blue.jpg','https://x.test/common.jpg']);
  assert.equal(items[0].offer_id,'red');assert.equal(items[1].price,'120.00');
});
test('latest chart preserves all 23 rows and ambiguity, overrides old XXL rule',()=>{
  const l=defaultStandards();assert.equal(l.items[0].rows.length,23);
  assert.deepEqual(standardValues(l,'size','2XL',{gender:'女'}),['54']);
  assert.deepEqual(standardValues(l,'size','XXXL',{gender:'女'}),['56']);
  assert.deepEqual(standardValues(l,'size','4XL',{gender:'女'}),['58','60','62']);
  assert.deepEqual(standardValues(l,'size','S',{gender:'男'}),[]);
  assert.equal(validateStandards(l).length,1);
});
test('standard revisions conflict and separate workspaces never share changes',()=>{
  const make=()=>({value:null,setting(){return this.value;},setSetting(k,v){this.value=v;},event(){}}),a=make(),b=make();
  const l=readStandards(a);l.items[0].name='Changed';saveStandards(a,l);
  assert.throws(()=>saveStandards(a,l),/更新/);
  assert.notEqual(readStandards(b).items[0].name,'Changed');
});
test('source-specific color mapping corrects old values only when requested and preserves SKU groups',async()=>{
  const library={revision:2,items:[{id:'c',name:'款号颜色',kind:'color',enabled:true,gender:'',sourceKey:'123',rows:[{input:'8003',output:'酒红色'}]}]};
  const source={source:'1688',sourceKey:'123',variants:[{sku:'a',name:'8003 / S',sourceAttributes:[{name:'颜色',value:'8003'}]},{sku:'b',name:'8003 / M',sourceAttributes:[{name:'颜色',value:'8003'}]}]};
  const input={variants:source.variants.map(v=>({sku:`123-${v.sku}`,name:v.name,attributes:[{id:10096,values:[{dictionary_value_id:9,value:'白色'}]},{id:8292,values:[{value:`123-${v.sku}`}]}]}))};
  const fields=[{id:10096,name:'颜色',dictionary_id:1,is_required:false},{id:8292,name:'合并至一张卡片',is_required:true},{id:10097,name:'颜色名称',is_required:false}];
  const lookup=async()=>({result:[{id:5,value:'红色'}]});
  const result=await fillFromSource(input,source,fields,lookup,'',{library,refreshStandards:true});
  const values=id=>result.draft.variants.map(v=>v.attributes.find(a=>a.id===id)?.values[0]);
  assert.deepEqual(values(10096).map(v=>v?.dictionary_value_id),[5,5]);
  assert.equal(values(8292)[0].value,values(8292)[1].value);
  assert.equal(result.draft.variants[0].sku,'123-a');
  const missing=await fillFromSource(input,{...source,sourceKey:'456'},fields,lookup,'',{library,refreshStandards:true});
  assert.ok(missing.unresolved.some(x=>x.id===10096));
});
