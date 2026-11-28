import {cleanText} from './source-reader.ts';
import type {ProductSource} from './product-source.ts';
const text=(v:unknown)=>typeof v==='string'?cleanText(v).slice(0,500):'';
const number=(v:unknown)=>typeof v==='number'||typeof v==='string'&&/^\d+(?:\.\d+)?$/.test(v)?Number.isFinite(Number(v))&&Number(v)>0?Number(v):null:null;
const array=(v:any):any[]=>Array.isArray(v)?v:[];
// Read the JSON literal only. Scripts, expressions, getters and callbacks are
// never evaluated. Scanning balances strings/braces before JSON.parse.
export function read1688State(body:string):any|null{
 const m=/\bwindow\.__INIT_DATA\s*=\s*(?=\{)/.exec(body);if(!m)return null;
 const start=m.index+m[0].length;let depth=0,quoted=false,escaped=false;
 for(let i=start;i<body.length&&i-start<2000000;i++){
  const c=body[i];if(quoted){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')quoted=false;continue;}
  if(c==='"')quoted=true;else if(c==='{')depth++;else if(c==='}'&&--depth===0){try{return JSON.parse(body.slice(start,i+1))}catch{return null}}
 }return null;
}
export function apply1688Page(body:string,url:string,out:ProductSource){
 const u=new URL(url),id=/^\/offer\/(\d+)\.html$/.exec(u.pathname)?.[1];
 if(!['m.1688.com','detail.1688.com'].includes(u.hostname)||!id)return false;
 const state=read1688State(body),g=state?.globalData,temp=g?.tempModel;
 if(!temp||String(temp.offerId)!==id)return false;
 const components=Object.values(state.data||{}).filter((v:any)=>v&&typeof v==='object') as any[];
 const get=(name:string)=>components.find(v=>v.componentType===`@ali/cmod-od-wap-${name}`&&(!v.data?.offerId||String(v.data.offerId)===id))?.data||{};
 const attributes=array(get('offer-attribute').propsList),main=get('main-pic'),price=get('offer-price'),logistics=get('offer-logistics');
 out.title=text(temp.offerTitle)||text(get('offer-title').title)||out.title;
 out.brand=text(attributes.find(v=>v.name==='品牌')?.value);out.model=text(attributes.find(v=>v.name==='货号')?.value);
 out.observations.push({name:'1688商品编号',value:id},{name:'供应商',value:text(temp.companyName)||text(temp.sellerLoginId)});
 for(const p of attributes.slice(0,20))if(text(p.name)&&text(p.value))out.observations.push({name:text(p.name),value:text(p.value)});
 const variants=[...new Set(array(main.skuImages).filter(v=>v?.type==='sku').map(v=>text(v.name)).filter(Boolean))].slice(0,80);
 // This observed mobile schema provides variant names, not per-SKU prices.
 // Never copy the hero/promotion price into these six (or other) variants.
 out.offers=variants.map((name,i)=>({id:`1688-variant-${i}`,label:name,sku:'',price:null,highPrice:null,currency:'CNY',kind:'exact',minQuantity:null,maxQuantity:null,availability:temp.saleOut===true?'SoldOut':'',seller:text(temp.companyName)||text(temp.sellerLoginId),basis:'1688页面列出的款式；未公开逐款单价、SKU编号和适用起订量，需要确认',expired:false}));
 if(!g.isPricePrivate&&!price.isPrivatePrice){
  out.referencePrices=[];
  for(const p of array(price.priceModel?.currentPrices).slice(0,8)){
   const amount=number(p.price),min=number(p.beginAmount);if(amount!==null)out.referencePrices.push({amount,minQuantity:min,currency:'CNY',caption:`${text(price.activityModel?.activityName)||'当前页面'}展示起价（未绑定所选规格）`});
  }
  for(const p of array(price.priceModel?.originalPrices).slice(0,8)){
   const amount=number(p.price);if(amount!==null)out.referencePrices.push({amount,minQuantity:number(p.beginAmount),currency:'CNY',caption:'划线参考价（不能视为单件可采购价）'});
  }
 }
 if(logistics.logistics)out.observations.push({name:'国内运费条件',value:text(logistics.logistics)});
 // unitWeight has no explicit unit or proof of packed weight in this payload.
 if(number(logistics.unitWeight)!==null)out.observations.push({name:'平台重量字段（单位及是否包装后待确认）',value:String(logistics.unitWeight)});
 out.warnings.push('已识别1688公开页原生数据；页面未公开各款实际价格，请选择款式并确认采购单价。','活动起价、划线价和推荐商品价格均不会自动计入成本。');
 if(logistics.logistics)out.warnings.push('国内运费依收货地址和采购数量变化；未把页面默认运费当作发往东莞的报价。');
 return true;
}
