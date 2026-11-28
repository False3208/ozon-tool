import test from 'node:test';
import assert from 'node:assert/strict';
import {toOzonItems} from '../packages/platforms/ozon.mjs';
import {validateDraft} from '../packages/core/validation.mjs';
test('free text without a safe style code is caught locally, dictionary IDs stay allowed',()=>{
  const d={images:[],variants:[{sku:'a',price:1,stock:999,attributes:[{id:10097,values:[{value:'奶油白色'}]}]}]};
  assert.ok(validateDraft(d,{mode:'live'}).some(i=>i.attributeId===10097));
  d.variants[0].attributes[0].values[0].value='8003【上衣+裙子】';
  assert.ok(!validateDraft(d,{mode:'live'}).some(i=>i.attributeId===10097));
});
test('Ozon style names retain the unique code without Chinese packaging descriptions',()=>{
  const d={images:[],variants:[{sku:'a',price:1,attributes:[{id:10097,values:[{value:'8008【上衣+裙子+围裙+丝带】'}]},{id:10096,values:[{dictionary_value_id:12,value:'白色'}]}]}]};
  const before=JSON.stringify(d);const item=toOzonItems(d)[0];
  assert.equal(item.attributes.find(a=>a.id===10097).values[0].value,'8008');
  assert.equal(item.attributes.find(a=>a.id===10096).values[0].dictionary_value_id,12);
  assert.equal(JSON.stringify(d),before);
});
