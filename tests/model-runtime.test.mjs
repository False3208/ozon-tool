import test from 'node:test';
import assert from 'node:assert/strict';
import {modelRuntime} from '../apps/server/model-runtime.mjs';
const config={baseUrl:'http://127.0.0.1:18080/v1',model:'gemma-local'};
test('image OCR requires Windows',async()=>{
 const result=await modelRuntime({setting:()=>config},{platform:'linux',fetchImpl:()=>{throw Error('must not connect');}});
 assert.equal(result.state,'unsupported');assert.equal(result.ready,false);
});
test('local model state distinguishes correct model, offline and unconfigured',async()=>{
 assert.equal((await modelRuntime({setting:()=>null},{platform:'win32'})).state,'unconfigured');
 assert.equal((await modelRuntime({setting:()=>config},{platform:'win32',fetchImpl:async()=>Response.json({data:[{id:'gemma-local'}]})})).state,'ready');
 assert.equal((await modelRuntime({setting:()=>config},{platform:'win32',fetchImpl:async()=>{throw Error('private network details');}})).state,'offline');
});
