import test from 'node:test';
import assert from 'node:assert/strict';
import {selectPublicationCategory} from '../apps/server/category-model.mjs';
const tree=[{description_category_id:12,category_name:'服饰',children:[{type_id:31,type_name:'保暖手套'},{type_id:32,type_name:'防护手套'},{type_id:33,type_name:'连衣裙'},{type_id:34,type_name:'滑雪手套',disabled:true}]}];
const draft={storeId:'store1',title:'Термоперчатки',pricingConfig:{product:{category:'保暖手套 · All / Термоперчатки / Аксессуары'}}};
const source={title:'男女冬季加厚保暖手套',sourceAttributes:[]};
function workspace(choice){const settings=new Map([['aiConfig',{baseUrl:'http://127.0.0.1:18080/v1',model:'gemma-local'}]]);let calls=0;
 return {setting:k=>settings.get(k),setSetting:(k,v)=>settings.set(k,v),assistantFetch:async(u,o)=>{calls++;const body=JSON.parse(o.body);assert.ok(body.max_tokens<=300);assert.ok(!body.response_format);const data=JSON.parse(body.messages[1].content);assert.ok(data.candidates.length<=20);assert.ok(data.pricingCategory.includes('保暖手套'));return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(choice)}}]});},get calls(){return calls;}};}
test('LLM chooses only actual shop category candidates and repeated preparation reuses result',async()=>{
 const w=workspace({categoryId:12,typeId:31,reason:'保暖用途'});
 assert.equal((await selectPublicationCategory(w,draft,source,tree)).typeId,31);
 await selectPublicationCategory(w,draft,source,tree);assert.equal(w.calls,1);
});
test('invented or disabled IDs cannot be accepted',async()=>{
 for(const typeId of [999,34])assert.equal(await selectPublicationCategory(workspace({categoryId:12,typeId}),draft,source,tree),null);
});
