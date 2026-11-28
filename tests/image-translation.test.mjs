import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile} from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {ROOT} from '../apps/server/database.mjs';
import {ImageTranslationService} from '../apps/server/image-translation.mjs';

async function fixture(){
 const root=await mkdtemp(path.join(ROOT,'tmp','image-trans-test-'));await mkdir(path.join(root,'media'));
 const settings=new Map();const draft={id:'draft-1',revision:1,images:['https://cbu01.alicdn.com/test.jpg']};
 const workspace={draft:id=>{assert.equal(id,draft.id);return draft;},setting:key=>key==='translationProvider:custom'?{baseUrl:'http://127.0.0.1:18080/v1',model:'gemma-local'}:settings.get(key),setSetting:(key,value)=>settings.set(key,value)};
 const bytes=await sharp({create:{width:800,height:800,channels:3,background:'#ffffff'}}).png().toBuffer();
 let calls=0;
 const service=new ImageTranslationService({root,workspace,ocr:async()=>[{text:'厨房收纳',x:20,y:20,width:200,height:50}],fetchImpl:async()=>new Response(bytes),modelFetch:async(_u,o)=>{calls++;const input=JSON.parse(JSON.parse(o.body).messages[1].content);return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({items:input.items.map(i=>({id:i.id,text:'Хранение на кухне'}))})}}]});}});
 return {root,service,draft,calls:()=>calls};
}
test('image translation preserves originals, reuses model output and only renders a preview',async()=>{
 const f=await fixture();const before=JSON.stringify(f.draft);
 const scan=await f.service.analyze('draft-1',{revision:1,url:f.draft.images[0]});
 assert.equal(scan.regions[0].source,'厨房收纳');
 const translated=await f.service.translate('draft-1',{revision:1,id:scan.id,regions:scan.regions});
 assert.equal(translated.regions[0].target,'Хранение на кухне');
 await f.service.translate('draft-1',{revision:1,id:scan.id,regions:scan.regions});assert.equal(f.calls(),1);
 await f.service.translate('draft-1',{revision:1,id:scan.id,regions:scan.regions,force:true});assert.equal(f.calls(),2);
 const preview=await f.service.render('draft-1',{revision:1,id:scan.id,regions:translated.regions});
 assert.match(preview.previewUrl,/^\/media\/[a-f0-9-]+\.jpg$/);
 assert.equal((await sharp(await readFile(path.join(f.root,preview.previewUrl))).metadata()).width,800);
 assert.equal(JSON.stringify(f.draft),before);
 assert.equal(f.service.history('draft-1')[0].sourceUrl,f.draft.images[0]);
});
test('image translation rejects stale drafts, unsafe sources, invalid regions and foreign sessions',async()=>{
 const f=await fixture();await assert.rejects(f.service.analyze('draft-1',{revision:0,url:f.draft.images[0]}),/更新/);
 await assert.rejects(f.service.analyze('draft-1',{revision:1,url:'http://127.0.0.1/secret'}));
 const scan=await f.service.analyze('draft-1',{revision:1,url:f.draft.images[0]});
 await assert.rejects(f.service.render('draft-1',{revision:1,id:scan.id,regions:[{...scan.regions[0],x:-1,target:'test'}]}));
 await assert.rejects(f.service.render('draft-1',{revision:1,id:'../bad',regions:[]}));
 const other=await fixture();await assert.rejects(other.service.render('draft-1',{revision:1,id:scan.id,regions:[]}));
});
test('missing translations and cloud endpoints fail without applying a preview',async()=>{
 const f=await fixture(),scan=await f.service.analyze('draft-1',{revision:1,url:f.draft.images[0]});
 f.service.modelFetch=async()=>Response.json({choices:[{message:{content:'{"items":[]}'}}]});
 await assert.rejects(f.service.translate('draft-1',{revision:1,id:scan.id,regions:scan.regions}),/漏译/);
 assert.equal(f.service.history('draft-1')[0].previewUrl,undefined);
 const originalSetting=f.service.workspace.setting;
 f.service.workspace.setting=key=>key==='translationProvider:custom'?{baseUrl:'https://example.com',model:'cloud'}:originalSetting(key);
 await assert.rejects(f.service.translate('draft-1',{revision:1,id:scan.id,regions:scan.regions}),/本地/);
});
