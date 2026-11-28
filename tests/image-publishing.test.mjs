import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,access} from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {createImageHost} from './fixtures/image-host.mjs';
import {ImagePublisher} from '../apps/server/image-publishing.mjs';
import {openDatabase,ROOT} from '../apps/server/database.mjs';
import {Workspace} from '../apps/server/service.mjs';
async function fixture(t,hostOptions={}){
 const root=await mkdtemp(path.join(ROOT,'tmp','image-publish-')),token='a'.repeat(64),origin='https://images.example.test';
 const host=await createImageHost({root:path.join(root,'host'),token,origin,...hostOptions});await new Promise(r=>host.listen(0,'127.0.0.1',r));
 const base=`http://127.0.0.1:${host.address().port}`;
 const db=await openDatabase(root),w=new Workspace(db,{vault:async(_op,value)=>value});w.seedDemo();
 await mkdir(path.join(root,'media'),{recursive:true});const bytes=await sharp({create:{width:20,height:20,channels:3,background:'red'}}).png().toBuffer();
 await writeFile(path.join(root,'media/test.png'),bytes);let draft=w.drafts()[0];draft=w.saveDraft(draft.id,{...draft,images:['/media/test.png']});
 const fetcher=(url,options)=>fetch(base+new URL(url).pathname,options);
 const publisher=new ImagePublisher({root,workspace:w,fetchImpl:fetcher});await publisher.configure({origin,token,cleanup:true});
 t.after(async()=>{host.closeAllConnections();await new Promise(r=>host.close(r));db.close();});
 return {root,w,draft,bytes,base,publisher,fetcher,token};
}
test('automatic upload verifies public bytes, saves public URLs and removes only unreferenced uploaded local file',async t=>{
 const f=await fixture(t);const result=await f.publisher.publish(f.draft.id,{revision:f.draft.revision});
 assert.match(result.draft.images[0],/^https:\/\/images.example.test\/published-images\/[a-f0-9]{64}\.png$/);
 assert.deepEqual(Buffer.from(await(await f.fetcher(result.draft.images[0])).arrayBuffer()),f.bytes);
 await assert.rejects(access(path.join(f.root,'media/test.png')));assert.equal(result.cleaned,1);
 assert.equal((await f.publisher.publish(f.draft.id,{revision:result.draft.revision})).uploaded,0);
 assert.equal(f.publisher.redirect('/media/test.png'),result.draft.images[0]);
});

test('quota and free-disk reserve stop uploads without deleting local files',async t=>{
 for(const options of [{maxBytes:1},{reserveBytes:Number.MAX_SAFE_INTEGER}]){
  const f=await fixture(t,options);
  await assert.rejects(f.publisher.publish(f.draft.id,{revision:f.draft.revision}),/空间|上限/);
  await access(path.join(f.root,'media/test.png'));
  assert.equal(f.w.draft(f.draft.id).images[0],'/media/test.png');
  assert.equal((await f.publisher.storage()).usedBytes,0);
 }
});

test('failed public verification or revision conflict retains local bytes and original draft image',async t=>{
 const f=await fixture(t);f.publisher.fetchImpl=async(url,options)=>options?.method==='POST'?f.fetcher(url,options):new Response('wrong');
 await assert.rejects(f.publisher.publish(f.draft.id,{revision:f.draft.revision}),/校验/);
 await access(path.join(f.root,'media/test.png'));assert.equal(f.w.draft(f.draft.id).images[0],'/media/test.png');
 f.publisher.fetchImpl=async(url,options)=>{const r=await f.fetcher(url,options);if(options?.method==='POST')f.w.saveDraft(f.draft.id,{...f.w.draft(f.draft.id),title:'changed'});return r;};
 await assert.rejects(f.publisher.publish(f.draft.id,{revision:f.draft.revision}),/草稿已更新/);
 await access(path.join(f.root,'media/test.png'));
});
test('host rejects missing upload authorization and non-images; shared saved references prevent cleanup',async t=>{
 const f=await fixture(t);
 assert.equal((await fetch(f.base+'/api/images',{method:'POST',body:f.bytes})).status,401);
 assert.equal((await fetch(f.base+'/api/images',{method:'POST',headers:{Authorization:'Bearer '+f.token},body:'not an image'})).status,400);
 const second=f.w.createDraft(f.draft.product_id);f.w.saveDraft(second.id,{...second,images:['/media/test.png']});
 const result=await f.publisher.publish(f.draft.id,{revision:f.draft.revision});assert.equal(result.cleaned,0);await access(path.join(f.root,'media/test.png'));
});

test('workflow snapshots and saved assets retain their referenced local files',async t=>{
 const f=await fixture(t);
 f.w.db.prepare('INSERT INTO workflows VALUES (?,?,?,?,?,?)').run('workflow',1,'completed',JSON.stringify({images:['/media/test.png']}),'now','now');
 const result=await f.publisher.publish(f.draft.id,{revision:f.draft.revision});
 assert.equal(result.cleaned,0);await access(path.join(f.root,'media/test.png'));
});
