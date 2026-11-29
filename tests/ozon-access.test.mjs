import test from 'node:test';
import assert from 'node:assert/strict';
import {OzonAdapter} from '../packages/platforms/ozon.mjs';
test('category connection reports transport and credential failures separately', async()=>{
  const offline = new OzonAdapter({transport:async()=>{throw new TypeError('fetch failed');}});
  await assert.rejects(offline.categories(), e=>e.status===502 && /网络/.test(e.message));
  const unauthorized = new OzonAdapter({transport:async()=>new Response('',{status:401})});
  await assert.rejects(unauthorized.categories(), /HTTP 401.*Client ID/);
});
test('disabled API access gives a specific actionable message without retrying',async()=>{
 let calls=0;
 const adapter=new OzonAdapter({clientId:'123',apiKey:'test',transport:async()=>{calls++;return Response.json({code:7,message:'Api access disabled, please contact support'},{status:403});}});
 await assert.rejects(adapter.products(['sku']),e=>e.rejected===true&&/API 访问.*禁用/.test(e.message)&&/Ozon.*支持/.test(e.message));assert.equal(calls,1);
});
test('other denial responses remain rejected and untrusted text is not displayed',async()=>{
 const adapter=new OzonAdapter({clientId:'123',apiKey:'test',transport:async()=>new Response('<html>untrusted text</html>',{status:403})});
 await assert.rejects(adapter.products(['sku']),e=>e.rejected===true&&/HTTP 403/.test(e.message)&&!e.message.includes('untrusted'));
});
