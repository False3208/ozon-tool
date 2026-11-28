import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,access} from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {createApp} from '../apps/server/main.mjs';
import {ROOT} from '../apps/server/database.mjs';
import {createImageHost} from './fixtures/image-host.mjs';

test('publish preparation uploads only on explicit publishing, protects revisions and passes public images to platform',async t=>{
 const root=await mkdtemp(path.join(ROOT,'tmp','image-api-')),port=4816,token='a'.repeat(64),origin='https://images.example.test';
 const host=await createImageHost({root:path.join(root,'host'),token,origin});await new Promise(r=>host.listen(0,'127.0.0.1',r));
 const hostBase=`http://127.0.0.1:${host.address().port}`;let uploadCount=0,changeOnUpload=false,app,draft,submitted;
 const imagePublishingFetch=async(url,options)=>{
  if(options?.method==='POST'){uploadCount++;if(changeOnUpload)app.service.saveDraft(draft.id,{...app.service.draft(draft.id),title:'concurrent edit'});}
  return fetch(hostBase+new URL(url).pathname,options);
 };
 app=await createApp({root,port,startWorker:false,workspaceOptions:{vault:async(_op,value)=>value,imagePublishingFetch,adapterFactory:()=>({
  categories:async()=>({result:[{description_category_id:1,children:[{type_id:2,type_name:'test'}]}]}),attributes:async()=>({result:[]}),
  publish:async value=>{submitted=value;return {result:{task_id:123}};},
  status:async()=>({result:{items:[{offer_id:'test',status:'imported'}]}}),
  products:async offers=>({items:offers.map(offer_id=>({offer_id,price:'10',is_archived:false,is_autoarchived:false,visibility_details:{has_stock:true,has_price:true},statuses:{status_name:'Продается',moderate_status:'approved',validation_status:'success'}}))})
 })}});
 await new Promise(r=>app.server.listen(port,'127.0.0.1',r));
 t.after(async()=>{await app.close();host.closeAllConnections();await new Promise(r=>host.close(r));});
 const call=(route,input)=>fetch(`http://127.0.0.1:${port}/api`+route,{method:input?'POST':'GET',headers:{'X-Workspace-Token':app.internalToken,'Content-Type':'application/json'},...(input?{body:JSON.stringify(input)}:{})});
 app.service.seedDemo();draft=app.service.drafts()[0];
 draft=app.service.saveDraft(draft.id,{...draft,storeId:''});
 let response=await call(`/drafts/${draft.id}/prepare-publish`,{revision:draft.revision});assert.equal(response.status,200);
 const store=await app.service.saveStore({name:'test',mode:'live',clientId:'123',apiKey:'test',currency:'CNY'});
 await mkdir(path.join(root,'media'),{recursive:true});const bytes=await sharp({create:{width:20,height:20,channels:3,background:'blue'}}).png().toBuffer();await writeFile(path.join(root,'media','upload.png'),bytes);
 draft=app.service.saveDraft(draft.id,{...draft,storeId:store.id,currency:'CNY',categoryId:1,typeId:2,images:['/media/upload.png'],sourceReviewed:true});
 assert.equal((await call('/image-publishing/config',{origin,token,cleanup:true})).status,200);
 response=await call(`/drafts/${draft.id}/prepare-publish`,{revision:draft.revision,refreshStandards:true});assert.equal(response.status,200);draft=(await response.json()).draft;
 assert.equal(uploadCount,0);await access(path.join(root,'media/upload.png'));
 changeOnUpload=true;
 response=await call(`/drafts/${draft.id}/prepare-publish`,{revision:draft.revision,publishImages:true});assert.equal(response.status,409);
 await access(path.join(root,'media/upload.png'));changeOnUpload=false;draft=app.service.draft(draft.id);
 response=await call(`/drafts/${draft.id}/prepare-publish`,{revision:draft.revision,publishImages:true});assert.equal(response.status,200);draft=(await response.json()).draft;
 assert.match(draft.images[0],/^https:/);await assert.rejects(access(path.join(root,'media/upload.png')));
 // API submission still requires explicit user confirmation.
 assert.equal((await call(`/drafts/${draft.id}/publish`,{revision:draft.revision,confirmed:false})).status,400);
 response=await call(`/drafts/${draft.id}/publish`,{revision:draft.revision,confirmed:true});assert.equal(response.status,200,await response.text());
 await app.service.tick();assert.equal(submitted.images[0],draft.images[0]);
 const job=app.service.jobs()[0],snapshot=JSON.stringify(job.snapshot);
 response=await call(`/jobs/${job.id}/refresh`,{});assert.equal(response.status,200);
 const checked=app.service.jobs()[0];assert.equal(checked.status,'imported');assert.equal(checked.result.saleAudit.selling,draft.variants.length);assert.equal(JSON.stringify(checked.snapshot),snapshot);
});
