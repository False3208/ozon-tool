export type Channel = 'standard' | 'economy' | 'express';
export type Evidence = { source: string; date: string; confirmed: boolean };
export type FeeOverride = { amount:number; currency:'CNY'|'RUB' };
export type Product = {
 id: string; name: string; model: string; category: string; purchase: number | null;
 sourceUrl:string; sourceReadAt:string; sourceMethod:string; sourceSku:string; sourceQuantity:number; sourceSupplier:string;
 price: number | null; currency: 'CNY' | 'RUB'; fx: number; euroCny: number;
 fxMode:'manual'|'cbr-auto'; fxSource:string; fxDate:string; fxUpdatedAt:string;
 discount: number; subsidy: number; compensation: number;
 weight: number | null; length: number | null; width: number | null; height: number | null;
 battery: boolean; restricted: boolean; channel: Channel; freightMode: 'rets' | 'custom';
 customBase: number; customKg: number; divisor: number; weightStep: number; minWeight: number;
 freightExtra: number; freightScale: number;
 domestic: number; packaging: number; commissionLow: number; commissionMid: number; commissionHigh: number;
 commissionMode: 'tier' | 'fixed'; commissionBase: 'seller' | 'buyer';
 commissionStatus:'unresolved'|'catalog'|'manual'|'legacy'; commissionCatalogId:string; commissionSource:string;
 platformRate: number; platformMin: number; platformMax: number; contractRate: number;
 acquiring: number; withdraw: number; ad: number; reserve: number; extraRate: number;
 taxMode: 'manual' | 'exempt'; importTax: number | null; taxPayer: 'seller' | 'buyer';
 chinaTax: number | null; taxRate: number; labour: number; fixed: number; other: number;
 target: number; quoteDate: string; evidence: Record<string, Evidence>;
 feeOverrides:Record<string,FeeOverride>;
};
export const SOURCES = [
 {key:'commission',name:'Ozon 中国卖家佣金',url:'https://global-help.ozon.com/zh/commissions/ozon-fees/commissions?region=CHN',note:'选择中国卖家、realFBS及准确商品类型。内置类目表是会话历史文件，现行生效日待核实。'},
 {key:'logistics',name:'Ozon 合作物流收费',url:'https://global-help.ozon.com/zh/commissions/ozon-fees/partner-delivery-rates?region=CHN',note:'核对渠道、发货地、目的地、计费重及附加费。RETS内置报价为2026-07-24版本。'},
 {key:'services',name:'Ozon 其他服务费',url:'https://global-help.ozon.com/zh/commissions/ozon-fees/commissions-for-other-services?region=CHN',note:'物流平台费、合同服务费和收单费都需按实际账单确认，不能重复扣费。'},
 {key:'discount',name:'Ozon 折扣积分结算',url:'https://global-help.ozon.com/zh/accounting/discounts-for-customers/discount-points/?region=CHN',note:'卖家承担的折扣减少收入；平台补偿按已确认实际金额计入一次。'},
 {key:'customs',name:'俄罗斯个人包裹关税',url:'https://docs.ozon.ru/common/ozon-global/customs/',note:'200欧元、31公斤仅用于个人包裹条件检查。超限、商业进口、应税品请录入海关或代理核定税额。'},
 {key:'eec',name:'欧亚经济委员会新规公告',url:'https://eec.eaeunion.org/news/novye-pravila-regulirovaniya-vneshney-elektronnoy-torgovli-zarabotayut-s-1-yanvarya-2027-goda/',note:'2026-09-18已核读：公告提出为2027-01-01应用新规做好准备。工具不提前套用新税率。'},
];
export const CHECKS = [ ['purchase','采购与规格'],['fees','类目及平台费'],['freight','物流与包装'],['tax','税费与附加成本'],['fx','汇率与结算'] ];
// Money is rounded from a decimal rational, never by multiplying a binary float
// by 100. Rates and weights are parsed from their decimal input representation.
type Fraction={n:bigint;d:bigint};
function fraction(v:number):Fraction {const [mantissa,exponent='0']=String(v).toLowerCase().split('e');const [whole,decimals='']=mantissa.split('.');const scale=decimals.length-Number(exponent);return {n:BigInt(whole+decimals)*(scale<0?10n**BigInt(-scale):1n),d:scale>0?10n**BigInt(scale):1n};}
function product(a:Fraction,b:Fraction):Fraction{return {n:a.n*b.n,d:a.d*b.d};}
function divide(a:Fraction,b:Fraction):Fraction{return {n:a.n*b.d,d:a.d*b.n};}
function sum(a:Fraction,b:Fraction):Fraction{return {n:a.n*b.d+b.n*a.d,d:a.d*b.d};}
function larger(a:Fraction,b:Fraction):Fraction{return a.n*b.d>=b.n*a.d?a:b;}
function within(a:Fraction,b:number){const f=fraction(b);return a.n*f.d<=f.n*a.d;}
function rounded(a:Fraction):number{const sign=a.n<0n?-1:1,n=a.n<0n?-a.n:a.n;return sign*Number((n*200n+a.d)/(2n*a.d))/100;}
function floorMoney(a:Fraction):number{const n=a.n*100n;return Number(n/a.d-(n<0n&&n%a.d!==0n?1n:0n))/100;}
export const round=(v:number)=>rounded(fraction(v));
export function convertMoney(value:number,fx:number,to:'CNY'|'RUB'){
 if(!Number.isFinite(value)||!Number.isFinite(fx)||fx<=0)throw Error('换算金额或汇率无效');
 return rounded(to==='RUB'?product(fraction(value),fraction(fx)):divide(fraction(value),fraction(fx)));
}
export function cnyToRubCeil(cny:number,fx:number){const value=product(product(fraction(cny),fraction(fx)),fraction(100));return Number((value.n+value.d-1n)/value.d)/100;}
export function meetsTarget(profit:number,revenue:number,target:number){const cost=fraction(profit),needed=product(fraction(revenue),product(fraction(target),fraction(.01)));return cost.n*needed.d>=needed.n*cost.d;}
const times=(...values:number[])=>rounded(values.map(fraction).reduce(product,{n:1n,d:1n}));
const addMoney=(...values:number[])=>rounded(values.map(fraction).reduce(sum,{n:0n,d:1n}));
const freightMoney=(base:number,rate:number,weight:number,scale:number,extra:number)=>rounded(sum(product(sum(fraction(base),product(fraction(rate),fraction(weight))),fraction(scale)),fraction(extra)));
const freshEvidence=()=>Object.fromEntries(CHECKS.map(([k])=>[k,{source:'',date:'',confirmed:false}]));
export const COST_NAMES=['采购成本','国内运输','运输包装','跨境运费','销售佣金','物流平台服务费','运输合同服务费','银行收单','汇兑提现准备','广告','售后净损失准备','其他比例服务','卖家承担进口税费','中国税费','人工与固定分摊','其他单件支出'] as const;
export function makeProduct(sample=false):Product {
 return {sourceUrl:'',sourceReadAt:'',sourceMethod:'',sourceSku:'',sourceQuantity:1,sourceSupplier:'',id:sample?'sample-g23':`sku-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,name:sample?'示例 · Incott G23 标准版':'新商品',model:sample?'G23 / PAW3395 / 1K接收器':'',category:sample?'游戏鼠标 · All':'待确认商品类型',purchase:sample?199:null,price:sample?449:null,currency:'CNY',fx:11,euroCny:8,fxMode:'manual',fxSource:'手动输入 / 示例值',fxDate:'',fxUpdatedAt:'',discount:0,subsidy:0,compensation:0,weight:sample?.3:null,length:sample?18:null,width:sample?12:null,height:sample?6:null,battery:sample,restricted:false,channel:'standard',freightMode:'rets',customBase:0,customKg:0,divisor:0,weightStep:0,minWeight:0,freightExtra:0,freightScale:1,domestic:5,packaging:3,commissionLow:12,commissionMid:sample?14.5:20,commissionHigh:sample?14.5:20,commissionMode:'tier',commissionBase:'seller',commissionStatus:sample?'legacy':'unresolved',commissionCatalogId:'',commissionSource:sample?'示例历史费率（2025-12-01），现行适用性待核验':'',platformRate:2,platformMin:15,platformMax:200,contractRate:.33,acquiring:2,withdraw:2,ad:8,reserve:5,extraRate:0,taxMode:'manual',importTax:0,taxPayer:'seller',chinaTax:0,taxRate:0,labour:0,fixed:0,other:0,target:15,quoteDate:'2026-07-24',evidence:freshEvidence(),feeOverrides:{}};
}
export function updateProductField<K extends keyof Product>(old:Product,key:K,value:Product[K]):Product{
 const next={...old,[key]:value,evidence:Object.fromEntries(Object.entries(old.evidence).map(([k,e])=>[k,{...e,confirmed:false}]))};
 if(old[key]!==value&&['name','model','commissionMode','commissionLow','commissionMid','commissionHigh'].includes(key)){
  next.commissionStatus='unresolved';next.commissionCatalogId='';next.commissionSource='';
  if(key==='name'||key==='model')next.category='待重新识别商品类型';
 }
 return next;
}
export type Freight = {cost:number; band:string; billable:number; expression:string};
export function freight(p:Product, sellerPrice:number, nativeRub?:number):Freight {
 const w=p.weight!;const dims=[p.length!,p.width!,p.height!];const dimensionSum=dims.map(fraction).reduce(sum,{n:0n,d:1n}), max=Math.max(...dims);
 if(p.freightMode==='custom') {
  const vol=p.divisor>0?divide(dims.map(fraction).reduce(product,{n:1n,d:1n}),fraction(p.divisor)):fraction(0);
  let weight=larger(larger(fraction(w),vol),fraction(p.minWeight));
  if(p.weightStep>0){const steps=divide(weight,fraction(p.weightStep));weight=product({n:(steps.n+steps.d-1n)/steps.d,d:1n},fraction(p.weightStep));}
  const bw=Number(weight.n)/Number(weight.d);
  const cost=rounded(sum(sum(fraction(p.customBase),product(fraction(p.customKg),weight)),fraction(p.freightExtra)));
  return {cost,band:'自定义报价',billable:bw,expression:`${p.customBase} + ${p.customKg} × ${bw.toFixed(6).replace(/\.?0+$/,'')} kg + ${p.freightExtra}`};
 }
 if(p.channel==='express'&&(p.battery||p.restricted))throw Error('RETS特快线不承运此处标记的带电、带磁或电路板等货物，请换标准/经济线并向承运商确认。');
 const value=Math.ceil(nativeRub??times(sellerPrice,p.fx));let band='',base=0,per=0;
 const smallRate={standard:39.3,economy:28.1,express:50.5}[p.channel];
 if(value<=1500&&w<=.5&&within(dimensionSum,90)&&max<=60){band='Extra Small · 超级轻小件';base=3.37;per=smallRate;}
 else if(value<=1500&&w>=.5&&w<=30&&within(dimensionSum,150)&&max<=60&&p.channel!=='express'){band='Budget · 低客单轻小件';base=25.83;per=p.channel==='standard'?28.1:19.1;}
 else if(value>=1501&&value<=7000&&w<=2&&within(dimensionSum,150)&&max<=60){band='Small · 轻小件';base=17.97;per=smallRate;}
 else if(value>=1501&&value<=7000&&w>=2&&w<=30&&within(dimensionSum,250)&&max<=150&&p.channel==='standard'){band='Big · 大件';base=40.44;per=28.1;}
 else if(value>=7001&&value<=250000&&w<=5&&within(dimensionSum,250)&&max<=150){band='Premium Small · 高客单轻小件';base=24.71;per=smallRate;}
 else if(value>=7001&&value<=250000&&w>=5&&w<=30&&within(dimensionSum,310)&&max<=150&&p.channel==='economy'){band='Premium Big · 高客单大件';base=69.64;per=25.8;}
 else throw Error('当前货值、重量、尺寸或渠道没有匹配的RETS报价。请选择合适渠道，或录入承运商自定义报价。');
 return {cost:freightMoney(base,per,w,p.freightScale,p.freightExtra),band,billable:w,expression:`(${base} + ${per} × ${w} kg) × ${p.freightScale} + ${p.freightExtra}`};
}
const numericKeys=['purchase','price','fx','euroCny','discount','subsidy','compensation','weight','length','width','height','customBase','customKg','divisor','weightStep','minWeight','freightExtra','freightScale','domestic','packaging','commissionLow','commissionMid','commissionHigh','platformRate','platformMin','platformMax','contractRate','acquiring','withdraw','ad','reserve','extraRate','importTax','chinaTax','taxRate','labour','fixed','other','target'] as const;
export function validate(p:Product,skipPrice=false):string[] {
 const e:string[]=[];
 if(p.commissionStatus==='unresolved')e.push('请在平台与经营费用中识别并选择商品类目，或确认手动佣金费率。');
 for(const k of numericKeys){if(skipPrice&&k==='price')continue;const v=p[k];if(v!==null&&(!Number.isFinite(v)||v<0||v>100000000))e.push(`${k} 需是0至1亿内的有效数字。`);}
 if(p.purchase===null)e.push('请填写实际采购价。');
 if(!skipPrice&&(!p.price||p.price<=0))e.push('请填写大于0的标价。');
 if(!p.weight||p.weight<=0)e.push('请填写包装后重量。');
 if(!p.length||!p.width||!p.height)e.push('请填写包装长、宽、高。');
 if(p.fx<.000001||p.euroCny<.000001)e.push('汇率不得小于0.000001。');
 if(p.discount>=100||p.target>=100)e.push('卖家折扣及目标利润率必须小于100%。');
 for(const k of ['commissionLow','commissionMid','commissionHigh','platformRate','contractRate','acquiring','withdraw','ad','reserve','extraRate','taxRate'] as const)if(p[k]>100)e.push('费率不能超过100%。');
 if(p.platformMin>p.platformMax)e.push('物流平台费下限不能高于上限。');
 if(p.compensation>p.subsidy)e.push('补偿不能超过对应的平台优惠；其他收入请另行核算。');
 for(const [name,o] of Object.entries(p.feeOverrides??{})){if(!COST_NAMES.includes(name as any)||!o||!Number.isFinite(o.amount)||o.amount<0||o.amount>1e8||!['CNY','RUB'].includes(o.currency))e.push('账单覆盖金额或币种无效。');}
 if(p.taxPayer==='buyer'&&p.feeOverrides?.['卖家承担进口税费'])e.push('买家另付进口税时，不可同时录入卖家进口税实扣。');
 return [...new Set(e)];
}
export type CostLine={name:string;value:number;planned:number;actual:boolean;basis:string;group:'goods'|'shipping'|'platform'|'operation'|'tax'};
function amountsAt(p:Product,overrideCny?:number){
 const price=overrideCny!==undefined?fraction(overrideCny):p.currency==='CNY'?fraction(p.price!):divide(fraction(p.price!),fraction(p.fx));
 const rubInput=overrideCny===undefined&&p.currency==='RUB';
 const nativeSellerRub=rubInput?rounded(product(fraction(p.price!),sum(fraction(1),product(fraction(p.discount),fraction(-.01))))):null;
 const seller=rubInput?convertMoney(nativeSellerRub!,p.fx,'CNY'):rounded(product(price,sum(fraction(1),product(fraction(p.discount),fraction(-.01)))));
 const buyer=addMoney(seller,-p.subsidy),revenue=addMoney(buyer,p.compensation);
 const listRub=rubInput?round(p.price!):rounded(product(price,fraction(p.fx)));
 const sellerRub=nativeSellerRub??times(seller,p.fx);
 const buyerRub=rubInput?addMoney(sellerRub,-times(p.subsidy,p.fx)):times(buyer,p.fx);
 const revenueRub=rubInput?addMoney(buyerRub,times(p.compensation,p.fx)):times(revenue,p.fx);
 return {seller,buyer,revenue,listRub,sellerRub,buyerRub,revenueRub};
}
function commissionAt(p:Product,amounts:ReturnType<typeof amountsAt>){
 const base=p.commissionBase==='seller'?amounts.seller:amounts.buyer;
 const rub=p.commissionBase==='seller'?amounts.sellerRub:amounts.buyerRub;
 const rate=p.commissionMode==='fixed'?p.commissionHigh:rub<=1500?p.commissionLow:rub<=5000?p.commissionMid:p.commissionHigh;
 const tier=p.commissionMode==='fixed'?'固定费率':rub<=1500?'≤1,500 RUB':rub<=5000?'1,500 < 金额 ≤ 5,000 RUB':'>5,000 RUB';
 return {base,rub,rate,tier,planned:times(base,rate,.01)};
}
// This preview and the full profit calculation use the same monetary path.
// It is available before weight/purchase inputs have been completed.
export function commissionQuote(p:Product){
 if(p.commissionStatus==='unresolved')return null;
 if(p.price===null||p.price<=0||p.fx<.000001||![p.price,p.fx,p.discount,p.subsidy,p.compensation,p.commissionLow,p.commissionMid,p.commissionHigh].every(v=>Number.isFinite(v)&&v>=0&&v<=1e8)||p.discount>=100||p.compensation>p.subsidy||[p.commissionLow,p.commissionMid,p.commissionHigh].some(v=>v>100))return null;
 const amounts=amountsAt(p);if(amounts.buyer<0)return null;
 const quote=commissionAt(p,amounts),o=p.feeOverrides?.['销售佣金'];
 if(o&&(!Number.isFinite(o.amount)||o.amount<0||o.amount>1e8||!['RUB','CNY'].includes(o.currency)))return null;
 return {...quote,value:o?(o.currency==='RUB'?convertMoney(o.amount,p.fx,'CNY'):round(o.amount)):quote.planned,actual:!!o};
}
function exemptInRange(p:Product,seller:number){const limit=product(fraction(p.euroCny),fraction(200));const value=fraction(seller);return value.n*limit.d<=limit.n*value.d&&p.weight!<=31;}
export function calculate(p:Product,overrideCny?:number){
 const errors=validate(p,overrideCny!==undefined);if(errors.length)return {ok:false as const,errors};
 const list=overrideCny??(p.currency==='CNY'?p.price!:convertMoney(p.price!,p.fx,'CNY'));
 if(overrideCny!==undefined&&(!Number.isFinite(overrideCny)||overrideCny<=0||overrideCny>1e8))return {ok:false as const,errors:['模拟标价无效。']};
 const {seller,buyer,revenue,listRub,sellerRub,buyerRub,revenueRub}=amountsAt(p,overrideCny);
 if(buyer<0||revenue<=0)return {ok:false as const,errors:['平台优惠不得超过卖家折后价，有效收入必须大于0。']};
 let ship:Freight;try{ship=freight(p,seller,sellerRub);}catch(e){return {ok:false as const,errors:[(e as Error).message]};}
 const fee=commissionAt(p,{seller,buyer,revenue,listRub,sellerRub,buyerRub,revenueRub}),commission=fee.rate;
 const lines:CostLine[]=[];const add=(name:string,value:number,basis:string,group:CostLine['group'])=>{
  const o=p.feeOverrides?.[name];const actualValue=o?(o.currency==='RUB'?rounded(divide(fraction(o.amount),fraction(p.fx))):round(o.amount)):round(value);
  lines.push({name,value:actualValue,planned:round(value),actual:!!o,basis:o?`账单 ${o.amount} ${o.currency}；替代预算 ${round(value).toFixed(2)} CNY`:basis,group});
 };
 add('采购成本',p.purchase!,'实际含税进货价','goods');add('国内运输',p.domestic,'每件分摊','shipping');add('运输包装',p.packaging,'每件包装','shipping');add('跨境运费',ship.cost,ship.expression,'shipping');
 add('销售佣金',fee.planned,`${p.commissionBase==='seller'?'卖家折后价':'买家商品实付'} × ${commission}%`,'platform');
 let platformRub=product(p.currency==='RUB'&&overrideCny===undefined?fraction(sellerRub):product(fraction(seller),fraction(p.fx)),product(fraction(p.platformRate),fraction(.01)));
 if(platformRub.n*fraction(p.platformMin).d<fraction(p.platformMin).n*platformRub.d)platformRub=fraction(p.platformMin);
 if(platformRub.n*fraction(p.platformMax).d>fraction(p.platformMax).n*platformRub.d)platformRub=fraction(p.platformMax);
 add('物流平台服务费',p.platformRate===0?0:rounded(divide(platformRub,fraction(p.fx))),`卖家折后价 × ${p.platformRate}%；${p.platformMin}–${p.platformMax} RUB封顶保底`,'platform');
 add('运输合同服务费',times(seller,p.contractRate,.01),`卖家折后价 × ${p.contractRate}%`,'platform');
 add('银行收单',times(buyer,p.acquiring,.01),`买家实付 × ${p.acquiring}%（按账单确认）`,'platform');
 add('汇兑提现准备',times(revenue,p.withdraw,.01),`有效收入 × ${p.withdraw}%（预算）`,'operation');
 add('广告',times(revenue,p.ad,.01),`有效收入 × ${p.ad}%（预算）`,'operation');add('售后净损失准备',times(revenue,p.reserve,.01),`有效收入 × ${p.reserve}%（非退货率）`,'operation');add('其他比例服务',times(seller,p.extraRate,.01),`卖家折后价 × ${p.extraRate}%`,'platform');
 const issues:string[]=[];
 const exemptionInRange=exemptInRange(p,seller);
 if(p.taxMode==='exempt'&&!exemptionInRange)return {ok:false as const,errors:['超过个人包裹免税条件检查范围，请改为手动录入核定税额。']};
 if(p.taxMode==='exempt')issues.push('进口税费按个人自用、200欧元/31公斤内的条件假设为0；需核验现行规则与应税商品例外。');
 if(p.taxMode==='manual'&&p.importTax===null&&!p.feeOverrides?.['卖家承担进口税费'])issues.push('俄罗斯税费尚未填入，本结果暂按0计算。');
 if(p.chinaTax===null&&!p.feeOverrides?.['中国税费'])issues.push('中国税费尚未填入，本结果暂按0计算。');
 const duty=p.taxMode==='exempt'?0:(p.importTax??0);
 add('卖家承担进口税费',p.taxPayer==='seller'?duty:0,p.taxPayer==='seller'?'核定每件税额':'买家另付，不扣卖家利润','tax');
 add('中国税费', rounded(sum(fraction(p.chinaTax??0),product(fraction(revenue),product(fraction(p.taxRate),fraction(.01))))),`固定税额 + 有效收入 × ${p.taxRate}%（自定义核定口径）`,'tax');
 add('人工与固定分摊',addMoney(p.labour,p.fixed),'每件人工 + 固定费用分摊','operation');add('其他单件支出',p.other,'例如认证、代理、订阅分摊','operation');
 const total=addMoney(...lines.map(l=>l.value)),profit=addMoney(revenue,-total);
 if(p.freightMode==='rets')issues.push('RETS模板：2026-07-24历史报价；货值向上取整至卢布分档，计费重按实重；承运商计泡、进位或附加费请用自定义报价。');
 if(p.freightMode==='custom')issues.push('自定义物流和固定税额的有效货值范围需与报价一致；反算换价后需重新核价。');
 const unchecked=CHECKS.filter(([k])=>!isConfirmed(p.evidence[k])).map(([,n])=>n);
 if(unchecked.length)issues.push(`待核验：${unchecked.join('、')}。`);
 const hasOverrides=Object.keys(p.feeOverrides??{}).length>0;
 if(hasOverrides)issues.push('已用账单金额替代对应费用；其余行仍按参数估算。若佣金账单已扣除平台补偿，请将收入中的对应补偿填0，避免重复计入。反算定价已停用。');
 const taxesComplete=(p.chinaTax!==null||!!p.feeOverrides?.['中国税费'])&&(p.taxMode==='exempt'||p.importTax!==null||!!p.feeOverrides?.['卖家承担进口税费']);
 return {ok:true as const,list:round(list),listRub,sellerRub,buyerRub,revenueRub,seller,buyer,revenue,compensation:p.compensation,buyerDuty:p.taxPayer==='buyer'?duty:0,total,profit,margin:profit/revenue*100,roi:p.purchase!>0?profit/p.purchase!*100:null,lines,ship,commission,issues,unchecked,taxesComplete,verified:unchecked.length===0&&taxesComplete,hasOverrides,purchaseCap:hasOverrides?null:floorMoney(sum(sum(fraction(round(p.purchase!)),fraction(profit)),product(fraction(revenue),product(fraction(-p.target),fraction(.01)))))};
}
export function isConfirmed(e?:Evidence){
 if(!e?.confirmed||!e.source.trim()||!e.date)return false;const age=(Date.now()-new Date(e.date+'T00:00:00Z').getTime())/86400000;return age>=-1&&age<=7;
}
// Breakpoints are found using the same rounded amounts as calculate(), including
// deep discounts. Within a segment every cost is nondecreasing, and a one-cent
// list-price rise can raise revenue by at most one cent. The safe jump therefore
// cannot skip a viable cent. A work-budget exhaustion fails closed.
export function solvePrice(p:Product,target=0):number|null {
 if(validate(p,true).length||!Number.isFinite(target)||target<0||target>=100||Object.keys(p.feeOverrides??{}).length)return null;
 const maximum=10000000,edges=[1,maximum+1];
 const cut=(predicate:(seller:number,buyer:number,revenue:number)=>boolean)=>{
  let lo=1,hi=maximum+1;
  while(lo<hi){const mid=Math.floor((lo+hi)/2),a=amountsAt(p,mid/100);if(predicate(a.seller,a.buyer,a.revenue))hi=mid;else lo=mid+1;}
  edges.push(lo);
 };
 cut((s,b,r)=>b>=0&&r>0);
 if(p.commissionMode==='tier')for(const threshold of [1500,5000])cut((s,b)=>times(p.commissionBase==='seller'?s:b,p.fx)>threshold);
 if(p.freightMode==='rets')for(const threshold of [1500,7000,250000])cut(s=>Math.ceil(times(s,p.fx))>threshold);
 if(p.taxMode==='exempt')cut(s=>!exemptInRange(p,s));
 const points=[...new Set(edges)].sort((a,b)=>a-b);let tries=0;
 for(let i=0;i<points.length-1;i++){
  let cent=points[i];const end=points[i+1]-1;
  while(cent<=end){
   if(++tries>40000)return null;
   const r=calculate(p,cent/100);if(!r.ok)break;
   const gap=target/100*r.revenue-r.profit;
   if(meetsTarget(r.profit,r.revenue,target))return cent/100;
   cent+=Math.max(1,Math.floor(gap*100)-1);
  }
 }
 return null;
}
export function money(v:number|null|undefined,currency='CNY'){return v==null||!Number.isFinite(v)?'—':new Intl.NumberFormat('zh-CN',{style:'currency',currency,maximumFractionDigits:2}).format(v);}
export function parseProduct(value:unknown):Product {
 if(!value||typeof value!=='object')throw Error('商品记录格式无效');
 const input=value as Record<string,unknown>,base=makeProduct(),out={...base} as any;
 const nullable=['purchase','price','weight','length','width','height','importTax','chinaTax'];
 const enums:Record<string,string[]>={commissionStatus:['unresolved','catalog','manual','legacy'],fxMode:['manual','cbr-auto'],currency:['CNY','RUB'],channel:['standard','economy','express'],freightMode:['rets','custom'],commissionMode:['tier','fixed'],commissionBase:['seller','buyer'],taxMode:['manual','exempt'],taxPayer:['seller','buyer']};
 for(const key of Object.keys(base)){
  if(key==='evidence'||key==='feeOverrides')continue;const v=input[key];if(v===undefined&&['fxMode','fxSource','fxDate','fxUpdatedAt','commissionCatalogId','commissionSource','sourceUrl','sourceReadAt','sourceMethod','sourceSku','sourceQuantity','sourceSupplier'].includes(key))continue;if(v===undefined&&key==='commissionStatus'){out[key]='legacy';continue;}if(v===undefined)throw Error('备份缺少字段：'+key);
  if(nullable.includes(key)){if(v!==null&&(typeof v!=='number'||!Number.isFinite(v)||v<0||v>1e8))throw Error('备份数值无效：'+key);}
  else if(typeof v!==typeof (base as any)[key])throw Error('备份字段类型错误：'+key);
  if(typeof v==='number'&&(!Number.isFinite(v)||v<0||v>1e8))throw Error('备份数值无效：'+key);
  if(typeof v==='string'&&(v.length>3000||(enums[key]&&!enums[key].includes(v))))throw Error('备份选项无效：'+key);
  out[key]=v;
 }
 if(!out.id||!out.name)throw Error('备份缺少商品名称或编号');
 if(out.sourceUrl){try{const u=new URL(out.sourceUrl);if(!['https:','http:'].includes(u.protocol)||u.username||u.password)throw Error()}catch{throw Error('采购来源链接格式无效')}}
 if(!Number.isSafeInteger(out.sourceQuantity)||out.sourceQuantity<1||out.sourceQuantity>100000)throw Error('采购数量格式无效');
 if(!['','public-page','uploaded-page','pasted-text','collected-data'].includes(out.sourceMethod))throw Error('商品资料来源类型无效');
 if(out.sourceReadAt&&!Number.isFinite(Date.parse(out.sourceReadAt)))throw Error('商品读取时间无效');
 out.evidence=freshEvidence();
 const ev=input.evidence as Record<string,Evidence>;
 for(const [key]of CHECKS){const e=ev?.[key];if(!e||typeof e.source!=='string'||typeof e.date!=='string'||typeof e.confirmed!=='boolean'||e.source.length>3000||e.date.length>20)throw Error('核验记录格式无效');out.evidence[key]={source:e.source,date:e.date,confirmed:e.confirmed};}
 out.feeOverrides={};
 if(input.feeOverrides!==undefined){
  if(!input.feeOverrides||typeof input.feeOverrides!=='object'||Array.isArray(input.feeOverrides))throw Error('账单覆盖记录格式无效');
  for(const [name,v]of Object.entries(input.feeOverrides)){const o=v as FeeOverride;if(!COST_NAMES.includes(name as any)||!o||typeof o!=='object'||!Number.isFinite(o.amount)||o.amount<0||o.amount>1e8||!['CNY','RUB'].includes(o.currency))throw Error('账单覆盖记录无效：'+name);out.feeOverrides[name]={amount:o.amount,currency:o.currency};}
 }
 return out as Product;
}
