import test from 'node:test';
import assert from 'node:assert/strict';
import {createLocalModelStarter} from '../apps/server/local-model-start.mjs';
const config={baseUrl:'http://127.0.0.1:18080/v1',model:'gemma-local'};
const setting=key=>key==='aiConfig'?config:null;
test('local starter reuses healthy model and skips other platforms/providers',async()=>{
  let launches=0;
  const options={platform:'win32',setting,exists:()=>true,health:async()=>true,launch:async()=>launches++};
  assert.equal(await createLocalModelStarter(options)(),'ready');
  assert.equal(await createLocalModelStarter({...options,platform:'linux'})(),'skipped');
  assert.equal(await createLocalModelStarter({...options,setting:()=>({baseUrl:'https://example.com',model:'gemma-local'})})(),'skipped');
  assert.equal(launches,0);
});
test('page opens coalesce model startup, cooldown prevents repeated launches, later opens recover',async()=>{
  let launches=0,time=100000,release;
  const start=createLocalModelStarter({platform:'win32',setting,exists:()=>true,health:async()=>false,
    now:()=>time,launch:()=>{launches++;return new Promise(resolve=>{release=resolve;});}});
  const a=start(),b=start();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(launches,1);release();
  assert.deepEqual(await Promise.all([a,b]),['started','started']);
  await start();assert.equal(launches,1);
  time+=31000;const c=start();await new Promise(resolve=>setImmediate(resolve));release();await c;
  assert.equal(launches,2);
});
test('failed launch is reported without crashing workbench and can retry',async()=>{
  const logs=[];let time=100000,calls=0;
  const start=createLocalModelStarter({platform:'win32',setting,exists:()=>true,health:async()=>false,
    now:()=>time,launch:async()=>{calls++;throw Error('failed');},log:message=>logs.push(message)});
  assert.equal(await start(),'failed');assert.equal(logs.length,1);
  time+=31000;await start();assert.equal(calls,2);
});
