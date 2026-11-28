import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sourceUrl,readPublicSource,SourceError} from '../lib/source-reader.ts';
import {parseProductPage,parseProductText,selectPurchase} from '../lib/product-source.ts';
import {productSourceResponse} from '../lib/product-source-api.ts';
import {importSourceProduct,sourceRecommendation} from '../lib/import-product.ts';
import {makeProduct,calculate,parseProduct} from '../lib/pricing.ts';
import {identifyCategory} from '../lib/category-match.ts';
const url='https://detail.1688.com/offer/730479353353.html';
const rows=JSON.parse(readFileSync('public/data/commissions.json','utf8'));
const html=x=>`<html><title>商品资料测试</title><script type="application/ld+json">${JSON.stringify(x)}</script></html>`;
const properties=[{name:'包装重量',value:250,unitCode:'GRM'},{name:'包装长',value:180,unitText:'mm'},{name:'包装宽',value:'0.12m'},{name:'包装高',value:6,unitText:'cm'}];
const fixture=()=>({'@type':'Product',name:'桌面手机支架',brand:{name:'示例品牌'},sku:'FIXTURE-BLACK',url,additionalProperty:properties,offers:{'@type':'Offer',price:'12.55',priceCurrency:'CNY',eligibleQuantity:{minValue:1,maxValue:9,unitCode:'C62'},availability:'https://schema.org/InStock',seller:{name:'测试供应商'}}});
let count=0;async function check(name,fn){await fn();count++;console.log('PASS',name)}
await check('1688 screenshot URL, desktop platforms and share text accepted',()=>{
 assert.equal(sourceUrl(url).href,url);assert.equal(sourceUrl(`看看这个商品 ${url} 【链接】`).href,url);
 assert.equal(sourceUrl('http://item.jd.com/123.html').protocol,'https:');
 assert.equal(sourceUrl('https://detail.tmall.com/item.htm?id=12&amp;skuId=34').searchParams.get('skuId'),'34');
});
await check('SSRF, credentials, spoofed domains, multiple URLs rejected',()=>{
 for(const v of ['https://127.0.0.1/','https://169.254.169.254/','https://1688.com.evil.example/','https://u:p@1688.com/','https://jd.com:444/','javascript:alert(1)',url+' https://jd.com/'])assert.throws(()=>sourceUrl(v),v);
});
await check('redirect destination checked before second fetch; cookies never forwarded',async()=>{
 let calls=0;await assert.rejects(()=>readPublicSource(url,async(u,options)=>{calls++;assert.equal(options.redirect,'manual');assert.equal(options.headers.Cookie,undefined);assert.equal(options.headers.Authorization,undefined);return new Response(null,{status:302,headers:{location:'https://127.0.0.1/'}})}));assert.equal(calls,1);
});
await check('HTTP 200 verification page is not treated as product success',async()=>{
 await assert.rejects(()=>readPublicSource(url,async()=>new Response('<script>window.location="/_____tmd_____/punish?x5secdata=fixture"</script>',{headers:{'content-type':'text/html'}})),e=>e instanceof SourceError&&e.code==='auth_required');
 assert.throws(()=>parseProductPage('<title>安全验证</title>',url),/验证/);
});
await check('login redirects stop without attempting login',async()=>{
 let calls=0;await assert.rejects(()=>readPublicSource(url,async()=>{calls++;return new Response(null,{status:302,headers:{location:'https://login.1688.com/member/signin.htm'}})}),e=>e.code==='auth_required');assert.equal(calls,1);
});
await check('response size and redirect bounds enforced',async()=>{
 await assert.rejects(()=>readPublicSource(url,async()=>new Response('x'.repeat(2500001),{headers:{'content-type':'text/html'}})),e=>e.code==='too_large');
 let calls=0;await assert.rejects(()=>readPublicSource(url,async()=>{calls++;return new Response(null,{status:302,headers:{location:url}})}),e=>e.code==='redirect');assert.equal(calls,4);
});
await check('explicit SKU, quantities, currency and package units extracted',()=>{
 const p=parseProductPage(html(fixture()),url);assert.equal(p.title,'桌面手机支架');assert.equal(p.brand,'示例品牌');assert.equal(p.offers[0].price,12.55);assert.equal(p.offers[0].sku,'FIXTURE-BLACK');assert.equal(p.offers[0].minQuantity,1);assert.deepEqual(p.package,{weight:.25,length:18,width:12,height:6});
});
await check('minimum, maximum and invalid order quantities block price adoption',()=>{
 const o=parseProductPage(html(fixture()),url).offers[0];assert.equal(selectPurchase(o,1),12.55);
 for(const q of [0,1.5,10,NaN,100001])assert.throws(()=>selectPurchase(o,q));
 assert.throws(()=>selectPurchase({...o,minQuantity:100},1,12.55),/至少/);
});
await check('aggregate lowest price never silently becomes SKU price',()=>{
 const f=fixture();f.offers={'@type':'AggregateOffer',lowPrice:'2.50',highPrice:'19.00',priceCurrency:'CNY',offerCount:5};const p=parseProductPage(html(f),url);assert.equal(p.offers[0].kind,'range');assert.throws(()=>selectPurchase(p.offers[0],1),/区间/);assert.equal(selectPurchase(p.offers[0],1,15),15);
});
await check('foreign, missing currency, expired, zero and unavailable prices fail closed',()=>{
 const o=parseProductPage(html(fixture()),url).offers[0];for(const patch of [{currency:'USD'},{currency:''},{expired:true},{price:0},{price:null},{availability:'OutOfStock'},{availability:'Discontinued'}])assert.throws(()=>selectPurchase({...o,...patch},1));assert.equal(selectPurchase({...o,currency:'USD'},1,90),90);
});
await check('per-weight and multi-unit prices require explicit per-sale-unit cost',()=>{
 const f=fixture();f.offers.eligibleQuantity={minValue:1,unitCode:'KGM'};assert.equal(parseProductPage(html(f),url).offers[0].price,null);
 f.offers.eligibleQuantity={minValue:1};f.offers.priceSpecification={referenceQuantity:{value:10,unitCode:'C62'}};assert.equal(parseProductPage(html(f),url).offers[0].price,null);
});
await check('net weight and unlabelled dimensions never used as package measurements',()=>{
 const f=fixture();delete f.additionalProperty;f.weight={value:.2,unitCode:'KGM'};f.width={value:10,unitCode:'CMT'};assert.deepEqual(parseProductPage(html(f),url).package,{weight:null,length:null,width:null,height:null});
 f.additionalProperty=[{name:'包装重量',value:250}];assert.equal(parseProductPage(html(f),url).package.weight,null);
});
await check('ProductGroup retains distinct SKU prices and corresponding package weight',()=>{
 const one=fixture(),two={...fixture(),sku:'FIXTURE-LARGE',color:'大号',additionalProperty:[{name:'包装重量',value:'500g'}],offers:{...fixture().offers,price:20}};
 const group={'@type':'ProductGroup',name:'手机支架',brand:'示例品牌',hasVariant:[one,two]};const p=parseProductPage(html(group),url);assert.equal(p.offers.length,2);assert.equal(p.offers[1].price,20);assert.equal(p.offers[1].package.weight,.5);assert.equal(p.package.weight,null);
 const imported=importSourceProduct(makeProduct(true),p,p.offers[1],1,rows,null);assert.equal(imported.weight,.5);assert.equal(imported.purchase,20);
});
await check('recommendations and multiple unrelated products cannot replace main item',()=>{
 const f=fixture();f.isRelatedTo={...fixture(),name:'推荐商品',offers:{...f.offers,price:1}};const p=parseProductPage(html(f),url);assert.equal(p.offers.length,1);assert.equal(p.offers[0].price,12.55);
 const a={...fixture(),url:undefined},b={...fixture(),name:'不相关商品',url:undefined};assert.equal(parseProductPage(html([a,b]),url).offers.length,0);
 const foreignGroup={'@type':'ProductGroup',name:'推荐套装',url:'https://item.jd.com/other.html',hasVariant:[b]};assert.equal(parseProductPage(html([f,foreignGroup]),url).offers[0].price,12.55);
});
await check('JavaScript and advertisement prices are never executed or guessed',()=>{
 const p=parseProductPage('<title>商品标题</title><script>globalThis.__BAD_EXECUTED=true;price=1</script><div>广告优惠9.9元</div>',url);assert.equal(p.offers.length,0);assert.equal(globalThis.__BAD_EXECUTED,undefined);
});
await check('pasted labelled source can be parsed without inventing blank values',()=>{
 const p=parseProductText('商品名称：桌面手机支架\n品牌：示例品牌\n采购价：12.55元\n起订量：1件\n包装重量：250g\n包装长：18cm\n包装宽：12cm\n包装高：6cm\n规格：黑色\n供应商：测试供应商',url);
 assert.equal(p.method,'pasted-text');assert.equal(p.offers[0].currency,'CNY');assert.equal(p.package.weight,.25);assert.equal(p.offers[0].seller,'测试供应商');
 assert.equal(parseProductText('商品名称：测试\n采购价：9-29元',url).offers.length,0);assert.equal(parseProductText('商品名称：测试\n采购价：9',url).offers[0].currency,'');
});
await check('import preserves business assumptions and clears SKU-specific costs',()=>{
 const old={...makeProduct(true),discount:30,importTax:50,chinaTax:40,feeOverrides:{'销售佣金':{amount:1,currency:'CNY'}},ad:11};const s=parseProductPage(html(fixture()),url);const p=importSourceProduct(old,s,s.offers[0],1,rows,null);
 assert.notEqual(p.id,old.id);assert.equal(p.purchase,12.55);assert.equal(p.ad,11);assert.equal(p.discount,0);assert.equal(p.importTax,0);assert.equal(p.chinaTax,0);assert.deepEqual(p.feeOverrides,{});assert.equal(p.commissionStatus,'catalog');assert.equal(p.sourceUrl,url);assert.equal(p.sourceSupplier,'测试供应商');assert.equal(p.evidence.purchase.confirmed,false);assert.equal(p.price,null);
});
await check('source metadata round trips; old backups migrate; hostile links rejected',()=>{
 const p=makeProduct(true);for(const k of ['sourceUrl','sourceReadAt','sourceMethod','sourceSku','sourceQuantity','sourceSupplier'])delete p[k];assert.equal(parseProduct(p).sourceUrl,'');assert.equal(parseProduct(p).sourceQuantity,1);
 assert.throws(()=>parseProduct({...makeProduct(true),sourceUrl:'javascript:alert(1)'}));assert.throws(()=>parseProduct({...makeProduct(true),sourceQuantity:0}));
 const s=parseProductPage(html(fixture()),url),imported=importSourceProduct(makeProduct(true),s,s.offers[0],1,rows,null);assert.deepEqual(parseProduct(imported),imported);
});
await check('included taxes default to zero; explicit missing taxes block recommendation',()=>{
 const s=parseProductPage(html(fixture()),url),p=importSourceProduct(makeProduct(true),s,s.offers[0],1,rows,null);assert.ok(sourceRecommendation(p).cny>0);assert.equal(sourceRecommendation({...p,importTax:null,chinaTax:null}).cny,null);
 const q={...p,importTax:0,chinaTax:0};const r=sourceRecommendation(q);assert.ok(r.cny>0);assert.ok(r.unverified.includes('fees'));const calculated=calculate({...q,price:r.cny});assert.equal(calculated.ok,true);assert.ok(calculated.margin>=q.target);assert.equal(calculated.profit,r.profit);
 const prior=calculate({...q,price:r.cny-.01});assert.ok(!prior.ok||prior.margin<q.target);
});
await check('car mount is not automatically classified as ordinary desktop stand',()=>{assert.equal(identifyCategory(rows,'车载手机支架','All').status,'ambiguous')});
const request=(body,origin='https://pricing-workbench.xian.chatgpt.site')=>new Request('https://pricing-workbench.xian.chatgpt.site/api/product-source',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
await check('endpoint denies other origins without network and serves no-store data',async()=>{
 let calls=0;const fetcher=async()=>{calls++;return new Response(html(fixture()),{headers:{'content-type':'text/html'}})};
 assert.equal((await productSourceResponse(request({url},'https://evil.example'),fetcher)).status,403);assert.equal(calls,0);
 const r=await productSourceResponse(request({url}),fetcher);assert.equal(r.status,200);assert.equal((await r.json()).product.offers[0].price,12.55);assert.match(r.headers.get('cache-control'),/no-store/);
});
await check('endpoint reports verification and oversized input without fake products',async()=>{
 const r=await productSourceResponse(request({url}),async()=>new Response('<script>/* _____tmd_____ */</script>',{headers:{'content-type':'text/html'}}));const v=await r.json();assert.equal(v.ok,false);assert.equal(v.code,'auth_required');assert.equal(v.product,undefined);
 let called=false;const big=await productSourceResponse(request({url:'x'.repeat(10001)}),async()=>{called=true;return new Response('')});assert.equal(big.status,422);assert.equal(called,false);
});
console.log(`${count} product import, source access and auto-pricing checks passed`);
