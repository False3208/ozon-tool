import assert from 'node:assert/strict';
import {makeProduct,calculate,freight,round,solvePrice,parseProduct,cnyToRubCeil,meetsTarget} from '../lib/pricing.ts';
let count=0;function check(name,fn){fn();count++;console.log('PASS',name)}
const base=()=>makeProduct(true);
check('decimal half-cent rounding',()=>{assert.equal(round(1.005),1.01);assert.equal(round(10.075),10.08);assert.equal(round(-10.075),-10.08)});
check('prior G23 per-line CNY calculation',()=>{const r=calculate(base());assert.equal(r.ok,true);assert.equal(r.profit,60.34);assert.equal(r.total,388.66);assert.equal(r.ship.cost,29.76);assert.equal(r.taxesComplete,true);assert.equal(r.verified,false)});
check('800 CNY SanDisk comparison',()=>{const p={...base(),price:800,purchase:300.29,weight:.1,packaging:2,commissionMode:'fixed',commissionHigh:20};const r=calculate(p);assert.equal(r.ok,true);assert.equal(r.profit,149.43);assert.equal(r.ship.cost,28.64)});
check('1500 RUB and 7000 RUB freight boundaries',()=>{const p={...base(),fx:10,weight:.1};assert.equal(freight(p,150).cost,7.3);assert.equal(freight(p,150.01).cost,21.9);assert.equal(freight(p,700).cost,21.9);assert.equal(freight(p,700.01).cost,28.64)});
check('all large and budget tiers; unsupported channels fail',()=>{assert.equal(freight({...base(),weight:.6},100).cost,42.69);assert.equal(freight({...base(),weight:3},200).cost,124.74);assert.equal(freight({...base(),weight:6,channel:'economy'},1000).cost,224.44);assert.throws(()=>freight({...base(),weight:6,channel:'standard'},1000));assert.throws(()=>freight({...base(),channel:'express'},449));assert.throws(()=>freight({...base(),length:160},449))});
check('volumetric weight and increment rounding',()=>{const r=freight({...base(),freightMode:'custom',customBase:10,customKg:20,divisor:6000,length:41,width:30,height:20,weight:1,weightStep:.5},449);assert.equal(r.billable,4.5);assert.equal(r.cost,100)});
check('platform fee min / max / zero',()=>{const find=p=>calculate(p).lines.find(x=>x.name==='物流平台服务费').value;assert.equal(find({...base(),price:50}),1.36);assert.equal(find({...base(),price:2000}),18.18);assert.equal(find({...base(),platformRate:0}),0)});
check('seller discount / platform compensation no double count',()=>{const p={...base(),acquiring:0};const a=calculate(p);const b=calculate({...p,subsidy:20,compensation:20});assert.equal(b.revenue,a.revenue);assert.equal(b.profit,a.profit);const c=calculate({...p,discount:10});assert.equal(c.seller,404.1);assert.equal(c.revenue,404.1);assert.equal(calculate({...p,subsidy:600}).ok,false)});
check('RUB input and CNY input agree',()=>{const a=calculate(base()),b=calculate({...base(),price:4939,currency:'RUB'});assert.equal(a.profit,b.profit)});
check('tax payer, missing zero distinction, exemption overflow',()=>{const p={...base(),importTax:20,chinaTax:0};assert.equal(calculate({...p,taxPayer:'buyer'}).profit-calculate(p).profit,20);assert.equal(calculate(p).taxesComplete,true);assert.equal(calculate({...p,taxMode:'exempt',price:2000}).ok,false)});
check('invalid entries do not create profitable results',()=>{for(const patch of [{purchase:null},{weight:null},{fx:0},{discount:100},{platformMin:300},{price:1e99},{ad:-1}])assert.equal(calculate({...base(),...patch}).ok,false)});
check('backup input validation',()=>{assert.deepEqual(parseProduct(base()),base());assert.throws(()=>parseProduct({...base(),weight:'0.3'}));assert.throws(()=>parseProduct({...base(),channel:'arbitrary'}));assert.throws(()=>parseProduct({...base(),evidence:{}}))});
const cases=[{...base(),purchase:10,price:100},{...base(),purchase:88,fx:10,commissionMid:40,commissionHigh:3},{...base(),purchase:35,discount:20,subsidy:20,compensation:20,commissionBase:'buyer'}];
for(const [i,p]of cases.entries()){check(`solver matches exhaustive cent search, scenario ${i+1}`,()=>{const found=solvePrice(p,15);assert.ok(found!==null);let exact=null;for(let c=1;c<=Math.round(found*100);c++){const r=calculate(p,c/100);if(r.ok&&r.profit+1e-8>=r.revenue*.15){exact=c/100;break;}}assert.equal(found,exact)})}
check('target and cent before target',()=>{const p=base(),t=solvePrice(p,15),r=calculate(p,t),prior=calculate(p,t-.01);assert.ok(r.margin>=15);assert.ok(prior.margin<15);assert.equal(t,462.68)});
check('actual bill replaces budget once, including RUB conversion and zero',()=>{
 const p={...base(),feeOverrides:{'销售佣金':{amount:550,currency:'RUB'},'广告':{amount:0,currency:'CNY'}}};
 const r=calculate(p),b=calculate(base());assert.equal(r.lines.find(x=>x.name==='销售佣金').value,50);assert.equal(r.lines.find(x=>x.name==='广告').value,0);
 assert.equal(r.profit,111.37);assert.equal(r.total,337.63);assert.equal(r.hasOverrides,true);assert.equal(r.purchaseCap,null);assert.equal(solvePrice(p,15),null);
 assert.equal(r.lines.find(x=>x.name==='销售佣金').planned,b.lines.find(x=>x.name==='销售佣金').value);
});
check('tax bill fills missing cost; buyer/seller conflict rejected',()=>{
 const p={...base(),feeOverrides:{'中国税费':{amount:5,currency:'CNY'},'卖家承担进口税费':{amount:0,currency:'CNY'}}};
 assert.equal(calculate(p).taxesComplete,true);assert.equal(calculate({...p,taxPayer:'buyer'}).ok,false);
 assert.equal(calculate({...p,feeOverrides:{bad:{amount:1,currency:'CNY'}}}).ok,false);
 assert.equal(calculate({...p,feeOverrides:{'中国税费':{amount:-1,currency:'CNY'}}}).ok,false);
});
check('old backups migrate and invalid override backups are rejected',()=>{
 const old=base();delete old.feeOverrides;assert.deepEqual(parseProduct(old).feeOverrides,{});
 assert.throws(()=>parseProduct({...base(),feeOverrides:{'销售佣金':{amount:1,currency:'USD'}}}));
});
check('exact physical billing step immediately above a boundary',()=>{
 const p={...base(),freightMode:'custom',customKg:10,weight:1.00000000001,weightStep:.5};
 assert.equal(freight(p,449).billable,1.5);assert.equal(freight(p,449).cost,15);
 const q={...p,weight:1,divisor:6000,length:10,width:10,height:60.0000000001};assert.equal(freight(q,449).billable,1.5);
});
check('RUB target conversion always rounds upward exactly',()=>{
 assert.equal(cnyToRubCeil(100.01,11.1),1110.12);assert.equal(cnyToRubCeil(.1,.1),.01);
 assert.equal(calculate(base(),Infinity).ok,false);assert.equal(calculate(base(),0).ok,false);
});
const deepBase={...base(),purchase:.1,domestic:0,packaging:0,freightMode:'custom',customBase:0,customKg:0,platformRate:0,acquiring:0,contractRate:0,ad:0,withdraw:0,reserve:0,importTax:0,chinaTax:0,fx:10000,commissionLow:60,commissionMid:90,commissionHigh:5};
for(const discount of [50,90,99])check(`exact tariff boundaries at ${discount}% seller discount`,()=>{
 const p={...deepBase,discount,subsidy:.13,compensation:.1,commissionBase:'buyer'};
 const found=solvePrice(p,15);assert.ok(found!==null);let exact=null;
 for(let c=1;c<=Math.round(found*100);c++){const r=calculate(p,c/100);if(r.ok&&r.profit+1e-8>=r.revenue*.15){exact=c/100;break;}}
 assert.equal(found,exact);
});
check('unsupported price ranges and invalid targets never produce a quote',()=>{
 assert.equal(solvePrice({...base(),freightMode:'custom',customBase:200000}),null);
 assert.equal(solvePrice(base(),100),null);assert.equal(solvePrice(base(),-1),null);
 assert.equal(solvePrice({...base(),weight:31,length:160}),null);
});
check('tax components round only once and purchase cap never rounds upward',()=>{
 const p={...base(),price:500,chinaTax:.005,taxRate:.001};
 assert.equal(calculate(p).lines.find(x=>x.name==='中国税费').value,.01);
 const q={...base(),target:15.1234,purchase:199.005};const r=calculate(q);
 const cap=calculate({...q,purchase:r.purchaseCap}),above=calculate({...q,purchase:r.purchaseCap+.01});
 assert.equal(meetsTarget(cap.profit,cap.revenue,q.target),true);assert.equal(meetsTarget(above.profit,above.revenue,q.target),false);
});
console.log(`${count} pricing checks passed`);
