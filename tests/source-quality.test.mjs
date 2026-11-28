import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceQuality} from '../packages/core/source-quality.mjs';
test('collection diagnostics list missing fields per SKU without inferring completeness',()=>{
 const p={images:['https://example.test/a.jpg'],variants:[{sku:'a',cost:0},{sku:'b',cost:9,image:'https://example.test/b.jpg'}],packaging:null};
 const q=sourceQuality(p);assert.equal(q.skuCount,2);assert.equal(q.missingCosts,1);assert.equal(q.missingVariantImages,1);assert.ok(q.issues.some(x=>x.sku==='a'&&x.field==='cost'));assert.ok(q.issues.some(x=>x.field==='packaging'));
 assert.equal(q.completenessConfirmed,false);assert.equal(p.variants[0].cost,0);
});
test('positive complete packaging and priced variants clear only corresponding warnings',()=>{
 const q=sourceQuality({images:['x'],variants:[{sku:'a',cost:1,image:'x'}],packaging:{length:1,width:2,height:3,weight:4}});
 assert.equal(q.issues.length,0);assert.equal(q.completenessConfirmed,false);
});
