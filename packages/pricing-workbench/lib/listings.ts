import {calculate,parseProduct,type Product} from './pricing.ts';
export const LISTING_STATUSES={draft:'待上架',listed:'已上架',paused:'已下架',archived:'已归档'} as const;
export type ListingStatus=keyof typeof LISTING_STATUSES;
export type ListingInput={id:string;revision:number;shop:string;sku:string;status:ListingStatus;listedAt:string;ozonUrl:string;supplier:string;supplierUrl:string;notes:string;product:Product};
export type ListingSummary={listCny:number;listRub:number;sellerCny:number;sellerRub:number;buyerCny:number;buyerRub:number;profitCny:number;margin:number;totalCny:number;discount:number;fx:number;taxesComplete:boolean;engine:string};
export type Listing=ListingInput&{name:string;model:string;summary:ListingSummary;createdAt:string;updatedAt:string};
export class ListingError extends Error{status:number;constructor(message:string,status=400){super(message);this.status=status;}}
export function validateListing(raw:unknown):ListingInput{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new ListingError('商品记录格式无效');
 const v=raw as Record<string,unknown>;
 const text=(key:string,max:number,required=false)=>{const x=v[key];if(typeof x!=='string'||x.length>max||(required&&!x.trim()))throw new ListingError(`${key} 为空或超出长度限制`);return x.trim();};
 const id=text('id',80,true);if(!/^[a-zA-Z0-9_-]{10,80}$/.test(id))throw new ListingError('记录编号无效');
 if(!Number.isSafeInteger(v.revision)||Number(v.revision)<0)throw new ListingError('记录版本无效');
 const status=text('status',12) as ListingStatus;if(!Object.hasOwn(LISTING_STATUSES,status))throw new ListingError('上架状态无效');
 const listedAt=text('listedAt',10);if(listedAt){const d=new Date(listedAt+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(listedAt)||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==listedAt||listedAt>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()))throw new ListingError('首次上架日期无效或在未来');}
 if((status==='listed'||status==='paused')&&!listedAt)throw new ListingError('已上架或已下架商品需要首次上架日期');
 const url=(key:string)=>{const x=text(key,2000);if(!x)return '';try{const u=new URL(x);if(!['https:','http:'].includes(u.protocol)||u.username||u.password)throw Error();return u.href;}catch{throw new ListingError(`${key} 请填写有效 http(s) 链接`);}};
 let product:Product;try{product=parseProduct(v.product);}catch(e){throw new ListingError((e as Error).message);}
 if(product.name.startsWith('示例 · '))throw new ListingError('请先填写真实商品名称，示例不能登记为店铺商品');
 const result=calculate(product);if(!result.ok)throw new ListingError(result.errors.join('；'));
 return {id,revision:Number(v.revision),shop:text('shop',100,true),sku:text('sku',100,true),status,listedAt,ozonUrl:url('ozonUrl'),supplier:text('supplier',200),supplierUrl:url('supplierUrl'),notes:text('notes',5000),product};
}
export function listingSummary(product:Product):ListingSummary{
 const r=calculate(product);if(!r.ok)throw new ListingError(r.errors.join('；'));
 return {listCny:r.list,listRub:r.listRub,sellerCny:r.seller,sellerRub:r.sellerRub,buyerCny:r.buyer,buyerRub:r.buyerRub,profitCny:r.profit,margin:r.margin,totalCny:r.total,discount:product.discount,fx:product.fx,taxesComplete:r.taxesComplete,engine:'2026-10-16.2'};
}
export function assertSameOrigin(request:Request){
 const origin=request.headers.get('origin');
 if(!origin||origin!==new URL(request.url).origin||request.headers.get('sec-fetch-site')==='cross-site')throw new ListingError('请从本站页面提交记录',403);
 if(!request.headers.get('content-type')?.startsWith('application/json'))throw new ListingError('请求必须为 JSON',415);
}
export function requireOwner(user:{userId:string}|null){if(!user?.userId)throw new ListingError('请登录后使用个人商品台账',401);return user.userId;}
export function csvCell(s:unknown){const v=String(s??'');return '"'+(/^[=+\-@\t\r]/.test(v)?"'"+v:v).replaceAll('"','""')+'"';}
export function listingsCsv(items:Listing[]){
 const rows:unknown[][]=[['店铺','SKU','商品','型号','状态','首次上架日','标价CNY','标价RUB','降价百分比','活动价CNY','活动价RUB','买家价CNY','买家价RUB','单件测算剩余CNY','利润率%','税费完整','采购价CNY','汇率RUB/CNY','汇率来源','汇率生效日','供应商','采购链接','Ozon链接','备注','更新版本','更新时间']];
 for(const x of items){const s=x.summary;rows.push([x.shop,x.sku,x.name,x.model,LISTING_STATUSES[x.status],x.listedAt,s.listCny,s.listRub,s.discount,s.sellerCny,s.sellerRub,s.buyerCny,s.buyerRub,s.profitCny,s.margin.toFixed(2),s.taxesComplete?'已填写':'未齐',x.product.purchase,s.fx,x.product.fxSource,x.product.fxDate,x.supplier,x.supplierUrl,x.ozonUrl,x.notes,x.revision,x.updatedAt]);}
 return '\uFEFF'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n');
}
