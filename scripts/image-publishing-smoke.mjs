import {mkdtemp,mkdir,writeFile,access} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {createApp} from '../apps/server/main.mjs';
import {createImageHost} from '../tests/fixtures/image-host.mjs';
import {ROOT} from '../apps/server/database.mjs';
const {chromium}=await import('playwright');
const root=await mkdtemp(path.join(ROOT,'tmp','image-publish-browser-')),token='b'.repeat(64),origin='https://images.example.test',port=4817;
const host=await createImageHost({root:path.join(root,'host'),token,origin});await new Promise(r=>host.listen(0,'127.0.0.1',r));
const hostBase=`http://127.0.0.1:${host.address().port}`;
const app=await createApp({root,port,startWorker:false,workspaceOptions:{vault:async(_op,value)=>value,imagePublishingFetch:(url,options)=>fetch(hostBase+new URL(url).pathname,options),adapterFactory:()=>({
 categories:async()=>({result:[{description_category_id:1,children:[{type_id:2,type_name:'test'}]}]}),attributes:async()=>({result:[]}),
 products:async offers=>({items:offers.map(offer_id=>({offer_id,price:'10',currency_code:'RUB',is_archived:false,is_autoarchived:false,visibility_details:{has_price:true,has_stock:true},statuses:{status_name:'Продается',moderate_status:'approved',validation_status:'success'},errors:[]}))})
})}});
await new Promise(r=>app.server.listen(port,'127.0.0.1',r));let browser;
try{
 app.service.seedDemo();const store=await app.service.saveStore({name:'Image test',mode:'live',currency:'RUB',clientId:'123',apiKey:'test'});
 await mkdir(path.join(root,'media'),{recursive:true});await writeFile(path.join(root,'media','smoke.png'),await sharp({create:{width:80,height:80,channels:3,background:'green'}}).png().toBuffer());
 let draft=app.service.drafts()[0];draft=app.service.saveDraft(draft.id,{...draft,storeId:store.id,categoryId:1,typeId:2,images:['/media/smoke.png'],sourceReviewed:true});
 browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`http://127.0.0.1:${port}/#settings`);
 const panel=page.locator('section').filter({has:page.getByRole('heading',{name:'图片自动上传与空间管理',exact:true})});
 await panel.getByPlaceholder('https://images.example.com').fill(origin);
 await panel.getByPlaceholder('填写图片服务的上传令牌').fill(token);
 await panel.getByRole('button',{name:'保存并测试图片上传连接'}).click();await panel.getByRole('status').waitFor();
 await page.getByRole('button',{name:'检查本机译图模型状态'}).click();await page.getByText('尚未配置本机译图模型',{exact:true}).waitFor();
 assert.match(await panel.getByRole('status').innerText(),/还能上传/);
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.screenshot({path:path.join(root,'storage-mobile.png'),fullPage:true});await page.setViewportSize({width:1440,height:1000});
 await page.goto(`http://127.0.0.1:${port}/#drafts`);await page.getByRole('button',{name:'编辑与校验'}).click();
 await page.getByRole('button',{name:'保存、校验并发布',exact:true}).click();
 await page.waitForURL('**/#jobs');
 const jobs=app.service.jobs();assert.equal(jobs.length,1);assert.equal(jobs[0].status,'queued');
 const snapshot=JSON.parse(app.db.prepare('SELECT snapshot FROM jobs').get().snapshot);assert.match(snapshot.images[0],/^https:\/\/images.example.test\/published-images\//);
 assert.equal(app.service.draft(draft.id).images[0],snapshot.images[0]);await assert.rejects(access(path.join(root,'media/smoke.png')));
 app.service.updateJob(jobs[0].id,'imported',{inventory:{status:'updated'}},'123');
 await page.reload();await page.getByRole('button',{name:'详情',exact:true}).click();
 await page.getByRole('button',{name:'检查平台可售状态'}).click();
 await page.getByText(`平台确认在售 ${snapshot.variants.length} / ${snapshot.variants.length} 个规格`,{exact:false}).waitFor();
 assert.equal(app.service.jobs()[0].result.inventory.status,'updated');
 assert.equal(app.db.prepare('SELECT snapshot FROM jobs').get().snapshot,JSON.stringify(snapshot));
 await page.goto(`http://127.0.0.1:${port}/#products`);await page.getByRole('button',{name:app.service.products()[0].title,exact:true}).click();
 await page.getByRole('heading',{name:'采集完整性检查',exact:true}).waitFor();
 assert.deepEqual(errors,[]);console.log(JSON.stringify({ok:true,checks:['settings connection','mobile layout','automatic upload on publish','public URL in immutable job','local cleanup'],root}));
}finally{await browser?.close();await app.close();host.closeAllConnections();await new Promise(r=>host.close(r));}
