import {cleanText,decodeHtml,sourceBlocked,sourceUrl} from './source-reader.ts';
import {apply1688Page} from './1688-page.ts';
export type SourceOffer={id:string;label:string;sku:string;price:number|null;highPrice:number|null;currency:string;kind:'exact'|'range';minQuantity:number|null;maxQuantity:number|null;availability:string;seller:string;basis:string;expired:boolean;package?:PackageData};
export type PackageData={weight:number|null;length:number|null;width:number|null;height:number|null};
export type ProductSource={url:string;platform:string;title:string;brand:string;model:string;fetchedAt:string;method:'public-page'|'uploaded-page'|'pasted-text'|'collected-data';offers:SourceOffer[];referencePrices?:{amount:number;minQuantity:number|null;currency:string;caption:string}[];package:PackageData;observations:{name:string;value:string}[];warnings:string[];status:'ready'|'partial';message:string};
const text=(v:unknown,max=500)=>typeof v==='string'?cleanText(v).slice(0,max):typeof v==='number'?String(v):'';
const label=(v:any)=>text(v?.name??v);
export function decimal(v:unknown){if(typeof v!=='number'&&(typeof v!=='string'||!/^\d+(?:\.\d+)?$/.test(v.trim())))return null;const n=Number(v);return Number.isFinite(n)&&n>=0&&n<=1e8?n:null;}
const type=(v:any,name:string)=>[v?.['@type']].flat().some(t=>typeof t==='string'&&(t===name||t===`https://schema.org/${name}`||t===`http://schema.org/${name}`));
const blankPackage=():PackageData=>({weight:null,length:null,width:null,height:null});
export function platformName(url:string){const h=new URL(url).hostname;return h.endsWith('1688.com')?'1688':h.endsWith('jd.com')?'京东':h.endsWith('tmall.com')?'天猫':h.endsWith('taobao.com')?'淘宝':h.endsWith('suning.com')?'苏宁':h.endsWith('vip.com')?'唯品会':h;}
function meta(html:string,key:string){for(const m of html.matchAll(/<meta\b[^>]*>/gi)){const attrs=Object.fromEntries([...m[0].matchAll(/([\w:-]+)\s*=\s*(["'])(.*?)\2/gs)].map(a=>[a[1].toLowerCase(),decodeHtml(a[3])]));if((attrs.property||attrs.name||'').toLowerCase()===key)return text(attrs.content)}return '';}
function amountWithUnit(v:unknown,unit:string,kind:'weight'|'length'){
 const raw=typeof v==='string'?v.trim():v;let n=decimal(raw),u=unit.trim().toLowerCase();
 if(n===null&&typeof raw==='string'){const m=raw.match(/^(\d+(?:\.\d+)?)\s*(kg|g|公斤|千克|克|cm|mm|m|厘米|毫米|米)$/i);if(m){n=Number(m[1]);u=m[2].toLowerCase()}}
 if(n===null||n<=0)return null;
 const factors:Record<string,number>=kind==='weight'?{kg:1,kilogram:1,kgm:1,'公斤':1,'千克':1,g:.001,grm:.001,'克':.001}:{cm:1,cmt:1,'厘米':1,mm:.1,mmt:.1,'毫米':.1,m:100,mtr:100,'米':100};
 const factor=factors[u];return factor?Number((n*factor).toPrecision(14)):null;
}
function packageProperty(out:PackageData,name:string,value:unknown,unit=''){
 if(/^(?:包装重量|包装后重量|毛重|package weight|gross weight)$/i.test(name))out.weight=amountWithUnit(value,unit,'weight');
 for(const [key,re]of [['length',/^(?:包装长|包装长度|package length)$/i],['width',/^(?:包装宽|包装宽度|package width)$/i],['height',/^(?:包装高|包装高度|package height)$/i]] as const)if(re.test(name))out[key]=amountWithUnit(value,unit,'length');
}
function base(url:string,method:ProductSource['method']):ProductSource{return {url,platform:platformName(url),title:'',brand:'',model:'',fetchedAt:new Date().toISOString(),method,offers:[],package:blankPackage(),observations:[],warnings:[],status:'partial',message:''};}
function finish(out:ProductSource){
 if(!out.title)out.warnings.push('未识别到商品标题，请补充真实商品名称。');
 if(!out.offers.some(o=>o.price!==null))out.warnings.push('未取得所选规格的可核对单价；请核实采购价，展示起价不用于计算。');
 if(out.offers.some(o=>o.kind==='range'))out.warnings.push('区间最低价不能直接视为所选规格的采购价。');
 if(out.offers.length>=80)out.warnings.push('最多读取80条报价，其他规格可能未列出。');
 if(out.offers.some(o=>o.minQuantity===null))out.warnings.push('页面未明确起订量，请确认是否支持单件采购。');
 if(Object.values(out.package).some(v=>v===null))out.warnings.push('包装重量或尺寸未齐；商品净重不自动作为物流计费重。');
 out.warnings.push('页面报价不等于结算价；优惠、运费、税费、库存及到货地条件需核对。');
 out.warnings=[...new Set(out.warnings)];out.status=out.title&&out.offers.some(o=>o.price!==null&&o.kind==='exact')?'ready':'partial';
 out.message=out.status==='ready'?'已解析到商品和报价，请核对具体规格与采购数量。':'已读取部分资料，仍有关键数据缺失。';return out;
}
export function parseProductPage(body:string,rawUrl:string,method:ProductSource['method']='public-page'):ProductSource{
 const url=sourceUrl(rawUrl).href;if(body.length>2500000)throw Error('商品资料超过2.5 MB上限。');if(sourceBlocked(body,url))throw Error('此文件或页面是验证/登录页，不能作为商品资料。');
 const out=base(url,method),docs:any[]=[];
 for(const s of body.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)){
  if(!/type\s*=\s*["']application\/ld\+json["']/i.test(s[1]))continue;
  try{docs.push(JSON.parse(s[2]))}catch{out.warnings.push('页面含无法解析的结构化片段，已跳过；没有执行网页脚本。')}
 }
 if(/^\s*[\[{]/.test(body)){try{docs.push(JSON.parse(body))}catch{}}
 let visits=0;const products:any[]=[];function walk(v:any,depth=0){if(!v||typeof v!=='object'||depth>18||visits++>5000)return;if(Array.isArray(v)){v.forEach(x=>walk(x,depth+1));return;}if(type(v,'Product'))products.push(v);for(const [k,x]of Object.entries(v))if(!['isRelatedTo','isSimilarTo','isAccessoryOrSparePartFor','isOftenBoughtWith','review'].includes(k))walk(x,depth+1);}
 docs.forEach(v=>walk(v));
 const key=(raw:string)=>{try{const u=new URL(raw,url);return u.hostname+u.pathname+(u.searchParams.get('id')?'?id='+u.searchParams.get('id'):'')}catch{return ''}};
 const same=products.filter(p=>typeof p.url==='string'&&key(p.url)===key(url));
 const unique=[...new Map((same.length?same:products).map(p=>[JSON.stringify([p.name,p.sku,p.model,p.offers]),p])).values()];
 // Multiple top-level products may be recommendations, not variants. Only a
 // ProductGroup/hasVariant relation permits aggregating them into SKU choices.
 const groups:any[]=[];let groupVisits=0;function groupWalk(v:any,depth=0){if(!v||typeof v!=='object'||depth>18||groupVisits++>5000)return;if(type(v,'ProductGroup')&&Array.isArray(v.hasVariant))groups.push(v);for(const [k,x]of Object.entries(v))if(!['isRelatedTo','isSimilarTo','isAccessoryOrSparePartFor','isOftenBoughtWith','review'].includes(k))groupWalk(x,depth+1)}docs.forEach(v=>groupWalk(v));
 const exactGroups=groups.filter(g=>typeof g.url==='string'&&key(g.url)===key(url)),unidentifiedGroups=groups.filter(g=>!g.url);
 const group=exactGroups.length===1?exactGroups[0]:unidentifiedGroups.length===1&&same.every(p=>unidentifiedGroups[0].hasVariant.includes(p))?unidentifiedGroups[0]:null;
 const selected=group?group.hasVariant.filter((x:any)=>type(x,'Product')):unique.length===1?unique:[];
 if(unique.length>1&&!group)out.warnings.push('页面含多个商品，无法确定主体商品，已停止自动采用报价。');
 out.title=label(group)||label(selected[0])||meta(body,'og:title')||text(body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
 out.brand=label(group?.brand??selected[0]?.brand);out.model=label(group?.model??selected[0]?.model)||text(selected[0]?.mpn);
 let offerIndex=0;
 for(const p of selected){
  const variantPackage=blankPackage();
  for(const prop of [p.additionalProperty??[]].flat()){if(!prop||typeof prop!=='object')continue;const n=text(prop.name,100),v=text(prop.value,180);if(n&&v){out.observations.push({name:(text(p.sku)?text(p.sku)+' · ':'')+n,value:v+(prop.unitText?' '+text(prop.unitText):'')});packageProperty(variantPackage,n,prop.value,text(prop.unitCode||prop.unitText));}}
  if(selected.length===1)out.package=variantPackage;
  if(p.weight)out.observations.push({name:'商品重量（不是包装计费重）',value:typeof p.weight==='object'?`${text(p.weight.value)} ${text(p.weight.unitText||p.weight.unitCode)}`:text(p.weight)});
  function addOffer(o:any){if(!o||typeof o!=='object'||out.offers.length>=80)return;
   const range=type(o,'AggregateOffer')||o.lowPrice!==undefined||o.highPrice!==undefined;
   const currency=text(o.priceCurrency||o.priceSpecification?.priceCurrency,20).toUpperCase();
   const price=decimal(range?o.lowPrice:o.price??o.priceSpecification?.price),high=decimal(o.highPrice);
   const q=o.eligibleQuantity??o.priceSpecification?.eligibleQuantity;const qUnit=text(q?.unitCode||q?.unitText).toLowerCase();
   const supportedQty=!qUnit||['c62','h87','ea','piece','pieces','件','个'].includes(qUnit);
   const min=supportedQty?decimal(q?.minValue??q?.value):null,max=supportedQty?decimal(q?.maxValue):null;
   const ref=o.priceSpecification?.referenceQuantity;const unsupportedRef=ref&&(decimal(ref.value)!==1||!['c62','h87','ea','件','个'].includes(text(ref.unitCode||ref.unitText).toLowerCase()));
   const expired=typeof o.priceValidUntil==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(o.priceValidUntil)&&o.priceValidUntil<new Date().toISOString().slice(0,10);
   const offer:SourceOffer={id:`offer-${++offerIndex}`,label:[label(p),text(p.color),text(p.size),text(o.name)].filter(Boolean).join(' · ').slice(0,600),sku:text(p.sku||o.sku||p.mpn,180),price:unsupportedRef||!supportedQty?null:price,highPrice:high,currency,kind:range?'range':'exact',minQuantity:min,maxQuantity:max,availability:text(o.availability,180).replace(/^https?:\/\/schema.org\//,''),seller:label(o.seller),basis:range?'Schema.org 区间报价':'Schema.org 单一报价',expired,package:variantPackage};
   if(price!==null||high!==null)out.offers.push(offer);
   if(unsupportedRef||!supportedQty)out.warnings.push('报价采用特殊计量单位，未自动换算成单件成本。');
   if(expired)out.warnings.push('页面标注的报价有效期已过，需要重新确认。');
   for(const nested of [o.offers??[]].flat())addOffer(nested);
  }
  for(const o of [p.offers??[]].flat())addOffer(o);
 }
 if(!out.offers.length&&apply1688Page(body,url,out)){out.observations=out.observations.slice(0,30);return finish(out);}
 // OG-only prices are display prices, with neither SKU nor MOQ guarantees.
 if(!out.offers.length&&selected.length===0&&unique.length<=1){const price=decimal(meta(body,'product:price:amount'));const currency=meta(body,'product:price:currency').toUpperCase();if(price!==null)out.offers.push({id:'meta-1',label:out.title,sku:'',price,highPrice:null,currency,kind:'exact',minQuantity:null,maxQuantity:null,availability:'',seller:'',basis:'页面展示价（未绑定SKU）',expired:false});}
 out.observations=out.observations.slice(0,30);return finish(out);
}
export function parseProductText(body:string,rawUrl:string):ProductSource{
 if(body.length>30000)throw Error('请只粘贴商品标题、所选规格和采购资料，最多30,000字。');
 const out=base(sourceUrl(rawUrl).href,'pasted-text');const lines=body.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 const field=(names:string)=>lines.map(x=>x.match(new RegExp('^(?:'+names+')\\s*[：:]\\s*(.+)$','i'))?.[1]).find(Boolean)||'';
 out.title=field('商品名称|商品标题|标题|名称');out.brand=field('品牌');out.model=field('型号|规格|所选规格');
 const value=field('采购价|成交单价|单价|价格'),currency=field('币种').toUpperCase();
 const match=value.match(/^(?:¥|￥|CNY\s*)?(\d+(?:\.\d+)?)(?:\s*(?:元|人民币|CNY))?$/i);
 const min=decimal(field('起订量|最小起订量').replace(/\s*(?:件|个)$/,''));
 if(match)out.offers.push({id:'text-1',label:[out.title,out.model].filter(Boolean).join(' · '),sku:field('SKU|货号'),price:Number(match[1]),highPrice:null,currency:/[¥￥元]|CNY|人民币/i.test(value)?'CNY':currency,kind:'exact',minQuantity:min,maxQuantity:null,availability:'',seller:field('供应商|店铺'),basis:'用户粘贴的所选规格资料',expired:false});
 for(const line of lines){const m=line.match(/^([^：:]{1,30})[：:]\s*(.+)$/);if(m){packageProperty(out.package,m[1],m[2]);if(out.observations.length<20)out.observations.push({name:m[1],value:m[2].slice(0,180)})}}
 out.warnings.push('资料由用户粘贴，未与平台实时接口交叉验证。');return finish(out);
}
export function selectPurchase(offer:SourceOffer,quantity:number,confirmedPrice:number|null=null){
 if(!Number.isSafeInteger(quantity)||quantity<1||quantity>100000)throw Error('采购数量需为1至100,000的整数。');
 if(offer.minQuantity!==null&&quantity<offer.minQuantity)throw Error(`该报价至少采购 ${offer.minQuantity} 件，不能用于 ${quantity} 件采购。`);
 if(offer.maxQuantity!==null&&quantity>offer.maxQuantity)throw Error('采购数量超过此报价适用范围。');
 if(/OutOfStock|Discontinued|SoldOut/i.test(offer.availability))throw Error('来源标注缺货或停售，不能自动采用该报价。');
 if(confirmedPrice!==null){const n=decimal(confirmedPrice);if(n===null||n<=0)throw Error('确认采购单价需大于0。');return n;}
 if(offer.currency!=='CNY')throw Error('来源未明确人民币报价，请核对并填写人民币采购单价。');
 if(offer.expired)throw Error('报价已过期，请重新核对并填写采购单价。');
 if(offer.kind==='range')throw Error('这是区间价，请先确认所选规格的实际采购单价。');
 if(offer.price===null||offer.price<=0)throw Error('未取得有效采购单价。');return offer.price;
}
