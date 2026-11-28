import {mkdtempSync,mkdirSync} from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createApp} from '../apps/server/main.mjs';
import {ROOT} from '../apps/server/database.mjs';
const {chromium}=await import('playwright');
mkdirSync(path.join(ROOT,'tmp'),{recursive:true});
const calls=[];
const app=await createApp({root:mkdtempSync(path.join(ROOT,'tmp','models-ui-')),port:4799,startWorker:false,workspaceOptions:{
 vault:async(action,value)=>action==='protect'?'protected:'+value:value.slice(10),
 translationFetch:async(url,init)=>{
  calls.push({url}); const body=JSON.parse(init.body);const sys=body.messages[0].content;
  const prefix=sys.includes('翻译为自然、准确的英语')?'Storage box':sys.includes('翻译为自然、准确的俄语')?'Коробка для хранения':'收纳盒';
  const texts=JSON.parse(body.messages[1].content).texts.map((_,i)=>prefix+' '+i);
  return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({texts})}}],usage:{prompt_tokens:120,completion_tokens:60}})};
 }
}});
await new Promise(resolve=>app.server.listen(4799,'127.0.0.1',resolve));
let browser;
try {
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:1100}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 await page.goto('http://127.0.0.1:4799/#settings');
 await page.getByLabel('翻译 API 密钥（本地免密服务可留空）').fill('fake-deepseek');
 await page.getByRole('button',{name:'保存并设为默认翻译',exact:true}).click();
 await page.getByText('翻译配置已保存',{exact:true}).waitFor();
 assert.equal(app.service.setting('translationActive'),'deepseek');
 await page.getByRole('button',{name:'保存并测试俄语和英语',exact:true}).click();

 await page.waitForFunction(()=>document.querySelectorAll('article').length===2 && !document.querySelector('button.is-loading'));
 assert.equal(calls.length,4);
 assert(calls.every(c=>c.url==='https://api.deepseek.com/chat/completions'));
 await page.getByLabel('翻译服务',{exact:true}).focus();
 await page.getByLabel('翻译服务',{exact:true}).press('ArrowDown');
 await page.getByRole('option',{name:'Gemini',exact:true}).click();
 await page.getByLabel('翻译 API 密钥（本地免密服务可留空）').fill('fake-gemini');
 await page.getByRole('button',{name:'保存并测试俄语和英语',exact:true}).click();
 await page.waitForFunction(()=>document.querySelectorAll('article').length===4 && !document.querySelector('button.is-loading'));
 assert.equal(calls.length,8);
 assert(calls.slice(4).every(c=>c.url.startsWith('https://generativelanguage.googleapis.com/')));
 assert.equal(app.service.setting('translationActive'),'deepseek');
 await page.screenshot({path:path.join(ROOT,'tmp','model-translation-settings.png'),fullPage:true});
 await page.setViewportSize({width:390,height:844});
 await page.screenshot({path:path.join(ROOT,'tmp','model-translation-mobile.png'),fullPage:true});
 console.log(await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).slice(0,12).map(e=>({tag:e.tagName,cls:e.className,width:e.getBoundingClientRect().width,text:e.textContent.slice(0,70)}))));
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
 assert.deepEqual(errors,[]);
 console.log('PASS: provider settings, isolated fake keys, RU/EN + Chinese samples for two mocked providers, cache separation, mobile layout. No live model calls.');
} finally {await browser?.close();await app.close();}


