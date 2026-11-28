import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {readListings,readListingHistory,saveListing} from '../lib/listing-repository.ts';
import {assertSameOrigin,ListingError} from '../lib/listings.ts';
import {productSourceResponse} from '../lib/product-source-api.ts';
import {parseCbrXml} from '../lib/fx.ts';
import {readPublicSource,cleanText} from '../lib/source-reader.ts';
import {SOURCES} from '../lib/pricing.ts';
export function createLocalApi({dbPath,database,fetcher=fetch}){
 if(!database&&dbPath!==':memory:')mkdirSync(dirname(dbPath),{recursive:true});const sqlite=database??new DatabaseSync(dbPath);
 if(!database)sqlite.exec(readFileSync(new URL('../drizzle/0000_melted_talkback.sql',import.meta.url),'utf8').replaceAll('CREATE TABLE ','CREATE TABLE IF NOT EXISTS ').replaceAll('CREATE UNIQUE INDEX ','CREATE UNIQUE INDEX IF NOT EXISTS ').replaceAll('CREATE INDEX ','CREATE INDEX IF NOT EXISTS '));
 function prepared(sql,values=[]){const s=sqlite.prepare(sql);return {bind:(...v)=>prepared(sql,v),first:async()=>s.get(...values)??null,all:async()=>({results:s.all(...values)}),run:async()=>({meta:{changes:Number(s.run(...values).changes)}})};}
 const db={prepare:prepared,batch:async queries=>{sqlite.exec('BEGIN');try{const results=[];for(const q of queries)results.push(await q.run());sqlite.exec('COMMIT');return results;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
 const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 async function handle(request){try{
  const url=new URL(request.url),path=url.pathname;
  if(!['localhost','127.0.0.1'].includes(url.hostname))return json({ok:false,message:'本地版仅允许本机访问'},403);
  const origin=request.headers.get('origin');if(origin&&origin!==url.origin||request.headers.get('sec-fetch-site')==='cross-site')return json({ok:false,message:'不允许其他网站访问本地资料'},403);
  if(path==='/api/listings'){
   if(request.method==='GET'){const id=url.searchParams.get('history');if(id&&!/^[a-zA-Z0-9_-]{10,80}$/.test(id))throw new ListingError('记录编号无效');return json(id?{ok:true,history:await readListingHistory(db,'local-owner',id)}:{ok:true,items:await readListings(db,'local-owner'),user:{displayName:'本机用户',email:'本地电脑'},local:true});}
   if(request.method==='POST'){assertSameOrigin(request);const raw=await request.text();if(raw.length>80000)throw new ListingError('记录过大',413);let body;try{body=JSON.parse(raw)}catch{throw new ListingError('JSON格式不正确')};return json({ok:true,item:await saveListing(db,'local-owner',body)});}
  }
  if(path==='/api/product-source'&&request.method==='POST')return productSourceResponse(request,fetcher);
  if(path==='/api/fx'&&request.method==='GET'){
   const now=new Date(),date=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',year:'numeric'}).format(now);
   const source='https://www.cbr.ru/scripts/XML_daily.asp?date_req='+encodeURIComponent(date);const page=await readPublicSource(source,fetcher);return json({ok:true,quote:parseCbrXml(page.body,now),url:page.url});
  }
  if(path==='/api/research'&&request.method==='GET'){
   const key=url.searchParams.get('source'),raw=url.searchParams.get('url'),source=SOURCES.find(x=>x.key===key);if(!source&&!raw)throw Error('请选择来源');const page=await readPublicSource(raw||source.url,fetcher);return json({ok:true,title:source?.name||cleanText(page.body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]||'来源页面'),url:page.url,fetchedAt:new Date().toISOString(),excerpt:cleanText(page.body).slice(0,850),offers:[],links:[],message:'公开页摘要；请核对生效日与适用性，费用不会自动改变。'});
  }
  return json({ok:false,message:'接口或请求方式不支持'},404);
 }catch(e){return json({ok:false,message:e.message||'本地操作失败'},e instanceof ListingError?e.status:422);}}
 return {handle,close:()=>{if(!database)sqlite.close()}};
}
