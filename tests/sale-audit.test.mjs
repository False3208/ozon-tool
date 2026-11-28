import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeSale} from '../packages/core/sale-audit.mjs';
test('sale audit distinguishes missing SKU, no stock, rejected update and platform-reported sale',()=>{
 const selling={offer_id:'a',price:'10',currency_code:'CNY',is_archived:false,is_autoarchived:false,visibility_details:{has_price:true,has_stock:true},statuses:{status_name:'Продается',moderate_status:'approved',validation_status:'success'},errors:[]};
 const rows=summarizeSale(['a','b','c','d','e'],{items:[selling,{...selling,offer_id:'b',visibility_details:{has_stock:false,has_price:true}}, {...selling,offer_id:'c',statuses:{...selling.statuses,moderate_status:'declined'}},{...selling,offer_id:'d',statuses:{status_name:'pending',moderate_status:'pending'}}]});
 assert.deepEqual(rows.map(x=>x.state),['selling','blocked','update_rejected','unknown','missing']);
 assert.equal(rows[2].platformSaysSelling,true);
 assert.match(rows[1].reasons.join(' '),/库存/);
});
test('duplicate or mismatched platform identifiers cannot count as confirmed selling',()=>{
 assert.equal(summarizeSale(['a'],{items:[{offer_id:'b'}]})[0].state,'missing');
 assert.equal(summarizeSale(['a'],{items:[{offer_id:'a'},{offer_id:'a'}]})[0].state,'unknown');
 assert.throws(()=>summarizeSale(['a'],{result:{}}),/格式/);
});
