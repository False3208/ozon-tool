import {makeProduct,solvePrice,calculate,cnyToRubCeil,meetsTarget,isConfirmed,type Product} from './pricing.ts';
import {identifyCategory} from './category-match.ts';
import {selectPurchase,type ProductSource,type SourceOffer} from './product-source.ts';
import type {Category,CatalogMeta} from './commission-import.ts';
export function importSourceProduct(current:Product,source:ProductSource,offer:SourceOffer,quantity:number,rows:Category[],meta:CatalogMeta|null,price:number|null=null):Product{
 if(!source.title.trim())throw Error('请先填写真实商品名称。');
 const purchase=selectPurchase(offer,quantity,price),p=makeProduct();
 // Keep business assumptions; never transfer another SKU's measurements,
 // fixed tax amounts, discounts, bill overrides, or verification flags.
 const settings=['fx','euroCny','fxMode','fxSource','fxDate','fxUpdatedAt','domestic','packaging','ad','reserve','withdraw','acquiring','extraRate','platformRate','platformMin','platformMax','contractRate','commissionBase','target','labour','fixed','freightMode','channel','customBase','customKg','divisor','weightStep','minWeight','freightExtra','freightScale','quoteDate'] as const;
 for(const key of settings)(p as any)[key]=current[key];
 p.name=[source.brand,source.title].filter((v,i)=>v&&(i===0?!source.title.includes(v):true)).join(' ');
 p.model=[source.model,offer.sku,offer.label!==source.title?offer.label:''].filter(Boolean).join(' / ').slice(0,1500);
 const pack=offer.package??source.package;p.purchase=purchase;p.weight=pack.weight;p.length=pack.length;p.width=pack.width;p.height=pack.height;
 p.sourceUrl=source.url;p.sourceReadAt=source.fetchedAt;p.sourceMethod=source.method;p.sourceSku=offer.sku;p.sourceQuantity=quantity;p.sourceSupplier=offer.seller;
 p.evidence.purchase={source:`${source.url} | ${offer.label} | ${quantity}件采购 | ${purchase} CNY/销售单位 | ${price!==null?'用户确认单价':offer.basis} | ${source.fetchedAt}`.slice(0,3000),date:source.fetchedAt.slice(0,10),confirmed:false};
 const explicitBrand=source.brand.trim();const brand=explicitBrand?rows.find(x=>x.brand.toLowerCase()===explicitBrand.toLowerCase())?.brand||'All':'auto';
 const match=identifyCategory(rows,`${p.name} ${source.model}`,brand);
 if(match.status==='matched'){
  const row=match.rows[0];p.category=`${row.name} · ${row.brand} / ${row.ru} / ${row.subgroupRu} / ${row.groupRu}`;p.commissionLow=row.rates[0];p.commissionMid=row.rates[1];p.commissionHigh=row.rates[2];p.commissionStatus='catalog';p.commissionCatalogId=row.id;
  p.commissionSource=meta?`${meta.filename} | 填报生效 ${meta.effectiveDate} | SHA-256 ${meta.sha256}`:'历史中国/香港 realFBS 表（2025-12-01），现行适用性待核验';
  p.evidence.fees={source:(p.commissionSource+' | '+p.category).slice(0,3000),date:'',confirmed:false};
 }
 // A title can flag a transport question, never prove the absence of batteries.
 p.battery=/电池|充电宝|锂电|battery|power bank/i.test(p.name+' '+p.model);
 p.restricted=/磁铁|强磁|magnet/i.test(p.name+' '+p.model);
 return p;
}
export function sourcePricingReadiness(p:Product){
 const missing:string[]=[];
 if(p.purchase===null)missing.push('所选规格采购价');
 if(p.commissionStatus==='unresolved')missing.push('商品类目与佣金');
 if(!p.weight)missing.push('包装后重量');if(!p.length||!p.width||!p.height)missing.push('包装长宽高');
 if(p.fx<=0||!Number.isFinite(p.fx))missing.push('有效汇率');
 const unverified=['purchase','fees','freight','tax','fx'].filter(k=>!isConfirmed(p.evidence[k]));
 if(p.importTax===null&&p.taxMode==='manual'&&!p.feeOverrides['卖家承担进口税费'])missing.push('进口税费（确认免税请填0或选择条件假设）');
 if(p.chinaTax===null&&!p.feeOverrides['中国税费'])missing.push('中国税费（已确认不收费填0）');
 return {missing,unverified};
}
export function sourceRecommendation(p:Product){
 const readiness=sourcePricingReadiness(p);
 // A link import cannot invent unknown taxes just to display a profitable price.
 if(readiness.missing.length)return {...readiness,cny:null,rub:null,profit:null,margin:null};
 const cny=solvePrice(p,p.target);if(cny===null)return {...readiness,cny:null,rub:null,profit:null,margin:null};
 const result=calculate({...p,currency:'CNY',price:cny});
 if(!result.ok)return {...readiness,cny:null,rub:null,profit:null,margin:null};
 const rub=cnyToRubCeil(cny,p.fx),rubResult=calculate({...p,currency:'RUB',price:rub});
 return {...readiness,cny,rub:rubResult.ok&&meetsTarget(rubResult.profit,rubResult.revenue,p.target)?rub:null,profit:result.profit,margin:result.margin};
}
