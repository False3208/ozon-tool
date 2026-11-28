import test from 'node:test';
import assert from 'node:assert/strict';
import {translateImageBatch} from '../packages/core/image-translation-batch.mjs';
test('batch translates text, skips empty/already translated images, reuses duplicates and isolates failure',async()=>{
 const calls=[],results=[];
 const request=async(action,data)=>{calls.push([action,data.url||data.id]);if(data.url==='bad')throw Error('识别失败');
  if(action==='analyze')return {id:data.url,regions:data.url==='empty'?[]:[{source:'中文'}]};
  if(action==='translate')return {...data,regions:[{source:'中文',target:'Текст'}]};
  return {...data,previewUrl:'/media/'+data.id+'.jpg'};};
 await translateImageBatch({images:['text','empty','bad','text','/media/old.jpg'],history:[{previewUrl:'/media/old.jpg'}],request,
  isCurrent:()=>true,onResult:r=>results.push(r)});
 assert.deepEqual(results.map(r=>r.status),['translated','skipped','failed','translated','skipped']);
 assert.equal(calls.filter(([a])=>a==='translate').length,1);
 assert.equal(results[3].url,'/media/text.jpg');
});
test('changing draft or leaving pane stops further requests and prevents applying late result',async()=>{
 let current=true;const results=[],calls=[];
 await translateImageBatch({images:['one','two'],history:[],isCurrent:()=>current,onResult:r=>results.push(r),
  request:async(action)=>{calls.push(action);current=false;return {id:'one',regions:[{}]};}});
 assert.deepEqual(calls,['analyze']);assert.deepEqual(results,[]);
});
