import type {ProductSource} from './product-source.ts';
import {importSourceProduct} from './import-product.ts';
import type {Product} from './pricing.ts';
import type {Category,CatalogMeta} from './commission-import.ts';
export const DATA_FIELDS={name:'商品名称 *',brand:'品牌',model:'规格 / 型号',sku:'SKU / 货号',price:'所选规格采购单价 *',currency:'采购币种 *',minQuantity:'该价起订量',weight:'包装后重量',weightUnit:'重量单位',length:'包装长',width:'包装宽',height:'包装高',dimensionUnit:'尺寸单位',supplier:'供应商',url:'采购链接（选填）',domestic:'单件国内运费 CNY',packaging:'单件包装费 CNY',importTax:'单件卖家进口税 CNY',chinaTax:'单件中国税费 CNY'} as const;
export type DataField=keyof typeof DATA_FIELDS;
export type DataDraft=Record<DataField,string>;
export type DataSet={label:string;rows:Record<string,string>[]};
export const blankData=():DataDraft=>Object.fromEntries(Object.keys(DATA_FIELDS).map(k=>[k,''])) as DataDraft;
const aliases:Record<DataField,string[]>={name:['商品名称','商品标题','标题','name','title','productName','subject'],brand:['品牌','brand'],model:['规格','所选规格','型号','model','spec','variant'],sku:['SKU','货号','sku','skuId'],price:['采购价','采购单价','单价','price','purchasePrice','unitPrice'],currency:['币种','采购币种','currency','priceCurrency'],minQuantity:['起订量','最小起订量','minQuantity','minOrderQuantity','moq'],weight:['包装后重量','包装重量','毛重','packageWeight','grossWeight','packageWeightKg','packageWeightG'],weightUnit:['重量单位','weightUnit'],length:['包装长','包装长度','packageLength','packageLengthCm'],width:['包装宽','包装宽度','packageWidth','packageWidthCm'],height:['包装高','包装高度','packageHeight','packageHeightCm'],dimensionUnit:['尺寸单位','dimensionUnit'],supplier:['供应商','店铺','supplier','sellerName'],url:['采购链接','商品链接','url','sourceUrl','productUrl'],domestic:['单件国内运费','domesticShippingCny'],packaging:['单件包装费','packagingCny'],importTax:['单件进口税','importTaxCny'],chinaTax:['单件中国税费','chinaTaxCny']};
const normalized=(v:string)=>v.toLowerCase().replace(/[\s_\-（）()]/g,'');
export function autoMap(row:Record<string,string>){return Object.fromEntries(Object.keys(DATA_FIELDS).map(k=>{const keys=Object.keys(row).filter(path=>aliases[k as DataField].some(a=>normalized(a)===normalized(path.split('.').at(-1)!)));return [k,keys.length===1?keys[0]:''];})) as Record<DataField,string>;}
export function mappedDraft(row:Record<string,string>,mapping:Record<DataField,string>):DataDraft{
 const d=blankData();for(const k of Object.keys(d) as DataField[])d[k]=row[mapping[k]]??'';
 if(!d.weightUnit){if(/(?:Kg|_kg|\(kg\))$/i.test(mapping.weight))d.weightUnit='kg';else if(/(?:WeightG|_g|\(g\))$/i.test(mapping.weight))d.weightUnit='g';}
 if(!d.dimensionUnit&&[mapping.length,mapping.width,mapping.height].every(x=>/cm$/i.test(x)))d.dimensionUnit='cm';
 return d;
}
function csv(text:string):DataSet[]{
 const delimiter=text.split(/\r?\n/,1)[0].includes('\t')?'\t':',';const rows:string[][]=[];let row:string[]=[],value='',quoted=false,closed=false;
 for(let i=0;i<=text.length;i++){const c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){value+='"';i++;}else{quoted=false;closed=true;}}else if(c===undefined)throw Error('CSV 引号未闭合');else value+=c;continue;}
  if(c==='"'&&!value&&!closed){quoted=true;continue;}if(c===delimiter||c==='\n'||c===undefined){row.push(value.trim());value='';closed=false;if(row.length>100)throw Error('最多100列');if(c!==delimiter){if(row.some(Boolean))rows.push(row);row=[];if(rows.length>501)throw Error('最多500条商品记录');}continue;}if(c==='\r'&&text[i+1]==='\n')continue;if(closed)throw Error('CSV 引号后有额外内容');value+=c;
 }
 if(rows.length<2)throw Error('CSV 需要表头和至少一条商品资料');const headers=rows.shift()!;
 if(headers.some(x=>!x)||new Set(headers).size!==headers.length)throw Error('CSV 表头不能为空或重复');
 return [{label:'表格',rows:rows.map((r,i)=>{if(r.length!==headers.length)throw Error(`CSV 第${i+2}行列数不匹配`);return Object.fromEntries(headers.map((h,n)=>[h,r[n]]));})}];
}
export function readCollected(input:string):DataSet[]{
 if(input.length>1000000)throw Error('资料最多1 MB；请只导出商品字段');const raw=input.replace(/^\uFEFF/,'').trim();if(!raw)throw Error('请先粘贴或导入采集结果');
 if(!/^[\[{]/.test(raw)){
  const lines=raw.split(/\r?\n/).filter(x=>x.trim());if(lines.every(x=>/^[^:：,\t]{1,50}[:：]/.test(x))){const pairs=lines.map(x=>{const m=x.match(/^([^:：]+)[:：]\s*(.*)$/)!;return [m[1].trim(),m[2].trim()]});if(new Set(pairs.map(x=>x[0])).size!==pairs.length)throw Error('文字资料有重复字段，请改成每行一个SKU的CSV');return [{label:'文字资料',rows:[Object.fromEntries(pairs)]}];}return csv(raw);
 }
 let root:any;try{root=JSON.parse(raw)}catch{throw Error('JSON 格式不正确，请粘贴原始 JSON，不要包含代码围栏');}
 const scalar=(v:any)=>v===null?'':typeof v==='string'||typeof v==='number'||typeof v==='boolean'?String(v):null;
 function flat(v:any,prefix='',depth=0,out:Record<string,string>={}):Record<string,string>{if(!v||typeof v!=='object'||Array.isArray(v)||depth>6)return out;for(const [k,x] of Object.entries(v)){if(['__proto__','constructor','prototype'].includes(k))continue;const key=prefix?prefix+'.'+k:k,s=scalar(x);if(s!==null)out[key]=s;else if(!Array.isArray(x))flat(x,key,depth+1,out);if(Object.keys(out).length>300)throw Error('字段过多，请仅导出商品与SKU资料');}return out;}
 const datasets:DataSet[]=[];let visited=0;
 function walk(v:any,path:string,context:Record<string,string>,depth=0){if(depth>6||++visited>1000)return;
  if(Array.isArray(v)){if(v.length>500)throw Error('单组最多500条记录');if(v.length&&v.every(x=>x&&typeof x==='object'&&!Array.isArray(x)))datasets.push({label:path,rows:v.map(x=>({...context,...flat(x)}))});return;}
  if(v&&typeof v==='object'){const parent={...context,...Object.fromEntries(Object.entries(flat(v)).map(([k,x])=>['上级.'+k,x]))};for(const [k,x]of Object.entries(v))if(x&&typeof x==='object')walk(x,path+'.'+k,parent,depth+1);}
 }
 if(Array.isArray(root))walk(root,'JSON',{});else if(root&&typeof root==='object'){walk(root,'JSON',{});const one=flat(root);if(Object.keys(one).length)datasets.push({label:'JSON 单个商品',rows:[one]});}else throw Error('JSON 应为商品对象或商品数组');
 if(!datasets.length)throw Error('没有找到商品对象或SKU记录');return datasets.slice(0,30);
}
function amount(raw:string,label:string,required=false){if(!raw.trim()){if(required)throw Error(`请填写${label}`);return null;}if(!/^\d+(?:\.\d+)?$/.test(raw.trim()))throw Error(`${label}需为单一数字，不能使用区间、优惠说明或公式`);const n=Number(raw);if(!Number.isFinite(n)||n>1e8)throw Error(`${label}数值过大`);return n;}
function measure(raw:string,unit:string,kind:'weight'|'length',label:string){if(!raw.trim())return null;const m=raw.trim().match(/^(\d+(?:\.\d+)?)\s*(kg|g|公斤|千克|克|cm|mm|m|厘米|毫米|米)?$/i);if(!m)throw Error(`${label}格式不正确`);const embedded=(m[2]||'').toLowerCase(),u=unit.trim().toLowerCase();const f:Record<string,number>=kind==='weight'?{kg:1,'公斤':1,'千克':1,g:.001,'克':.001}:{cm:1,'厘米':1,mm:.1,'毫米':.1,m:100,'米':100};if(embedded&&u&&f[embedded]!==f[u])throw Error(`${label}字段内单位和所选单位冲突`);if(!f[embedded||u])throw Error(`请选择${label}的单位`);const n=Number(m[1])*f[embedded||u];if(n<=0||n>1e8)throw Error(`${label}必须大于0且不超过1亿`);return Number(n.toPrecision(14));}
export function collectedSource(d:DataDraft):ProductSource{
 if(!d.name.trim()||d.name.length>500)throw Error('请填写不超过500字的商品名称');let price=d.price.trim();const match=price.match(/^(?:¥|￥|CNY\s*)?(\d+(?:\.\d+)?)(?:\s*(?:元|人民币|CNY))?$/i);if(!match)throw Error('采购单价必须是具体规格的单一价格，不能填区间或“起”价');
 const currency=d.currency.trim().toUpperCase()||(/[¥￥元]|CNY|人民币/i.test(price)?'CNY':'');if(!['CNY','RMB','人民币'].includes(currency))throw Error('请确认人民币采购单价，并将采购币种设为CNY');
 const purchase=amount(match[1],'采购单价',true)!;if(purchase<=0)throw Error('采购单价必须大于0');const min=amount(d.minQuantity,'起订量');if(min!==null&&(!Number.isSafeInteger(min)||min<1||min>100000))throw Error('起订量需为1至100000的整数');
 let url='';if(d.url.trim()){try{const u=new URL(d.url.trim());if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.href.length>2000)throw Error();url=u.href}catch{throw Error('采购链接应为完整http(s)网页地址，也可留空');}}
 const pack={weight:measure(d.weight,d.weightUnit,'weight','包装重量'),length:measure(d.length,d.dimensionUnit,'length','包装长'),width:measure(d.width,d.dimensionUnit,'length','包装宽'),height:measure(d.height,d.dimensionUnit,'length','包装高')};
 return {url,platform:'外部采集资料',title:d.name.trim(),brand:d.brand.trim().slice(0,200),model:d.model.trim().slice(0,500),fetchedAt:new Date().toISOString(),method:'collected-data',offers:[{id:'collected-1',label:d.model.trim()||d.name.trim(),sku:d.sku.trim().slice(0,180),price:purchase,highPrice:null,currency:'CNY',kind:'exact',minQuantity:min,maxQuantity:null,availability:'',seller:d.supplier.trim().slice(0,200),basis:'用户导入并确认的具体规格单价',expired:false,package:pack}],package:pack,observations:[],warnings:['用户提供的采集资料；未再次抓取或验证供应商当前价格。'],status:'ready',message:'已导入用户提供的商品资料。'};
}
export function applyCollected(current:Product,d:DataDraft,quantity:number,rows:Category[],meta:CatalogMeta|null){const source=collectedSource(d),p=importSourceProduct(current,source,source.offers[0],quantity,rows,meta);for(const k of ['domestic','packaging','importTax','chinaTax'] as const){const n=amount(d[k],DATA_FIELDS[k]);if(n!==null)p[k]=n;}p.evidence.purchase.source=`用户导入资料 | ${d.name} | ${d.model} | ${quantity}件采购 | ${d.price} CNY/销售单位 | ${d.url}`.slice(0,3000);return p;}
