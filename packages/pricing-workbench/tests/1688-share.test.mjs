import assert from 'node:assert/strict';
import {sourceUrl,shareTitle,sharedWebTarget,readPublicSource} from '../lib/source-reader.ts';
import {parseProductPage,selectPurchase} from '../lib/product-source.ts';
import {read1688State} from '../lib/1688-page.ts';
import {productSourceResponse} from '../lib/product-source-api.ts';
const short='https://qr.1688.com/s/O5INEyxS',target='https://m.1688.com/offer/812305105474.html';
const share='【抖音款金属直播手机支架360度旋转调节折叠懒人平板桌面手机支架】复制￥0sku9KB30b1ax￥，打开【手机阿里】或【支付宝-点首页进行搜索】查看：'+short+' CZ9065';
const deep='wireless1688://ma.m.1688.com/plugin?url='+encodeURIComponent(target+'?offerId=812305105474&share_token=fixture');
const component=(name,data)=>({componentType:'@ali/cmod-od-wap-'+name,data});
const fixture=()=>({data:{
 title:component('offer-title',{title:'桌面手机支架',offerId:812305105474}),
 main:component('main-pic',{offerId:'812305105474',skuImages:['灰色','紫色','2.0灰','2.0紫','3.0灰','3.0紫'].map(name=>({name,type:'sku'}))}),
 attrs:component('offer-attribute',{offerId:812305105474,propsList:[{name:'品牌',value:'测试品牌'},{name:'货号',value:'602'}]}),
 price:component('offer-price',{priceModel:{currentPrices:[{price:'0.80',beginAmount:2}],originalPrices:[{price:'1.60',beginAmount:1}]},activityModel:{activityName:'限时5折'},isPrivatePrice:false}),
 logistics:component('offer-logistics',{offerId:812305105474,logistics:'选择收货地后展示运费',unitWeight:0.1,postFeeValue:1})},
 globalData:{tempModel:{offerId:'812305105474',offerTitle:'桌面手机支架',companyName:'示例供应商'},isPricePrivate:false}});
const html=value=>`<title>桌面手机支架</title><script>window.__INIT_DATA=${JSON.stringify(value)}; globalThis.__SHOULD_NOT_RUN=true;</script>`;
let count=0;async function check(name,fn){await fn();count++;console.log('PASS',name)}
await check('exact user share and trailing code normalize identically',()=>{assert.equal(sourceUrl(share).href,short);assert.equal(sourceUrl(short+' CZ9065').href,short);assert.match(shareTitle(share),/^抖音款金属直播手机支架/)});
await check('plain HTTP 200 app URI resolves public product URL',()=>{const u=sharedWebTarget(deep,new URL(short));assert.equal(u.origin+u.pathname,target);assert.equal(u.searchParams.get('offerId'),'812305105474')});
await check('embedded app URL cannot redirect to private or unrelated destinations',()=>{
 for(const u of ['https://127.0.0.1/','https://m.1688.com.evil.example/offer/1.html','https://jd.com/offer/1.html','https://login.1688.com/','https://m.1688.com/other','javascript:alert(1)'])assert.throws(()=>sharedWebTarget('wireless1688://ma.m.1688.com/plugin?url='+encodeURIComponent(u),new URL(short)));
 assert.throws(()=>sharedWebTarget(deep.replace('ma.m.1688.com','evil.example'),new URL(short)));
});
await check('app URI parsing applies only to the observed 1688 short-link route',()=>{assert.equal(sharedWebTarget(deep,new URL(target)),null);assert.throws(()=>sharedWebTarget('<script>location='+JSON.stringify(target)+'</script>',new URL(short)))});
await check('reader follows short link without executing or requesting app scheme',async()=>{
 const seen=[];const p=await readPublicSource(share,async u=>{seen.push(String(u));return seen.length===1?new Response(deep,{headers:{'content-type':'text/plain;charset=GBK'}}):new Response(html(fixture()),{headers:{'content-type':'text/html'}})});
 assert.equal(seen.length,2);assert.ok(seen.every(v=>v.startsWith('https:')));assert.equal(p.requestedUrl,short);assert.ok(p.url.startsWith(target));assert.match(p.body,/__INIT_DATA/);
});
await check('challenge after short-link resolution stops with resolved product address',async()=>{
 let count=0;await assert.rejects(()=>readPublicSource(short,async()=>++count===1?new Response(deep,{headers:{'content-type':'text/plain'}}):new Response('<title>安全验证</title>',{headers:{'content-type':'text/html'}})),e=>e.code==='auth_required'&&e.resolvedUrl===target);assert.equal(count,2);
});
await check('native JSON parser tolerates braces inside strings and executes no script',()=>{const f=fixture();f.globalData.tempModel.offerTitle='支架 } "灰色" { ';const state=read1688State(html(f));assert.equal(state.globalData.tempModel.offerTitle,f.globalData.tempModel.offerTitle);assert.equal(globalThis.__SHOULD_NOT_RUN,undefined);assert.equal(read1688State('window.__INIT_DATA={bad:(()=>42)()}'),null)});
await check('native page reads all six variants and supplier, not six copies of start price',()=>{
 const p=parseProductPage(html(fixture()),target);assert.equal(p.title,'桌面手机支架');assert.equal(p.brand,'测试品牌');assert.equal(p.offers.length,6);assert.equal(p.offers[0].seller,'示例供应商');assert.ok(p.offers.every(o=>o.price===null&&o.sku===''));assert.equal(p.status,'partial');
 assert.deepEqual(p.referencePrices.map(x=>[x.amount,x.minQuantity]),[[.8,2],[1.6,1]]);assert.throws(()=>selectPurchase(p.offers[0],1));assert.equal(selectPurchase(p.offers[0],1,7.2),7.2);
});
await check('native start price cannot be adopted through OG metadata fallback',()=>{const p=parseProductPage('<meta property="product:price:amount" content="0.80"><meta property="product:price:currency" content="CNY">'+html(fixture()),target);assert.ok(p.offers.every(o=>o.price===null));});
await check('unqualified weight and default shipping fee are observations only',()=>{const p=parseProductPage(html(fixture()),target);assert.deepEqual(p.package,{weight:null,length:null,width:null,height:null});assert.match(p.observations.find(o=>o.name==='国内运费条件').value,/选择收货地/);assert.ok(p.warnings.some(v=>v.includes('东莞')))});
await check('native data must identify the requested offer, never a different product',()=>{const f=fixture();f.globalData.tempModel.offerId='123';const p=parseProductPage(html(f),target);assert.equal(p.offers.length,0);assert.equal(p.referencePrices,undefined)});
await check('private price flag never exposes reference amounts as current offers',()=>{const f=fixture();f.globalData.isPricePrivate=true;const p=parseProductPage(html(f),target);assert.equal(p.referencePrices,undefined);assert.ok(p.offers.every(o=>o.price===null))});
await check('whole-share API returns parsed data with short-link target',async()=>{
 let calls=0;const request=new Request('https://pricing-workbench.xian.chatgpt.site/api/product-source',{method:'POST',headers:{Origin:'https://pricing-workbench.xian.chatgpt.site','Content-Type':'application/json'},body:JSON.stringify({url:share})});
 const res=await productSourceResponse(request,async()=>++calls===1?new Response(deep,{headers:{'content-type':'text/plain'}}):new Response(html(fixture()),{headers:{'content-type':'text/html'}}));
 const result=await res.json();assert.equal(res.status,200);assert.ok(result.product.url.startsWith(target));assert.equal(result.product.offers.length,6);assert.equal(calls,2);
});
console.log(`${count} 1688 short-link and native-page checks passed`);
