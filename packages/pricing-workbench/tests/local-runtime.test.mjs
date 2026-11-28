import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {createLocalApi} from '../local/runtime.mjs';
import {makeProduct} from '../lib/pricing.ts';
const dir=mkdtempSync(resolve('local-runtime-test-')),dbPath=resolve(dir,'ledger.sqlite');let api=createLocalApi({dbPath});
const origin='http://127.0.0.1:4173';const req=(path,body,otherOrigin=origin)=>new Request(origin+path,{method:body?'POST':'GET',headers:body?{'Origin':otherOrigin,'Content-Type':'application/json'}:{},...(body?{body:JSON.stringify(body)}:{})});
const item={id:crypto.randomUUID(),revision:0,shop:'测试店',sku:'LOCAL-01',status:'draft',listedAt:'',ozonUrl:'',supplier:'测试',supplierUrl:'',notes:'测试',product:{...makeProduct(true),name:'本地支架',importTax:0,chinaTax:0}};
try{
 assert.equal((await api.handle(req('/api/listings'))).status,200);
 assert.equal((await api.handle(req('/api/listings',item,'https://example.com'))).status,403);
 assert.equal((await api.handle(new Request('http://evil.example:4173/api/listings'))).status,403);
 const saved=await(await api.handle(req('/api/listings',item))).json();assert.equal(saved.ok,true);assert.equal(saved.item.revision,1);
 api.close();api=createLocalApi({dbPath});const read=await(await api.handle(req('/api/listings'))).json();assert.equal(read.items.length,1);assert.equal(read.items[0].sku,'LOCAL-01');
 const next=await(await api.handle(req('/api/listings',{...saved.item,notes:'修改'}))).json();assert.equal(next.item.revision,2);
 assert.equal((await api.handle(req('/api/listings',saved.item))).status,409);
 const history=await(await api.handle(req('/api/listings?history='+item.id))).json();assert.equal(history.history.length,2);
 console.log('8 local persistence, revision and origin checks passed');
}finally{api.close();rmSync(dir,{recursive:true,force:true});}
