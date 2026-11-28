import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {identifyCategory,searchCategories} from '../lib/category-match.ts';
import {calculate,commissionQuote,makeProduct,parseProduct,solvePrice,updateProductField} from '../lib/pricing.ts';
const rows=JSON.parse(readFileSync(new URL('../public/data/commissions.json',import.meta.url),'utf8'));
let count=0;function check(name,fn){fn();count++;console.log('PASS',name)}
const sample=()=>makeProduct(true),identify=(text,brand='auto')=>identifyCategory(rows,text,brand);
check('specific accessories cannot inherit host-device rates',()=>{
 assert.equal(identify('罗技游戏鼠标垫').rows[0].en,'Mouse Pad');
 assert.equal(identify('存储卡收纳包').rows[0].en,'Memory Card Case');
 for(const text of ['鼠标接收器','游戏鼠标充电底座','绿联 USB 读卡器','闪迪 microSD 256GB 内存卡','U盘','游戏手柄','充电宝']){
  const r=identify(text);assert.equal(r.status,'missing',text);assert.equal(r.rows.length,0,text);
 }
});
check('unknown brands require explicit selection when exceptions exist',()=>{
 assert.equal(identify('绿联游戏鼠标').status,'ambiguous');
 const all=identify('绿联游戏鼠标','All');assert.equal(all.status,'matched');assert.deepEqual(all.rows[0].rates,[12,14.5,14.5]);
 const apple=identify('Apple 游戏鼠标');assert.equal(apple.status,'matched');assert.equal(apple.rows[0].brand,'Apple');assert.deepEqual(apple.rows[0].rates,[7,7,7]);
 assert.equal(identify('适用于苹果电脑的游戏鼠标').status,'ambiguous');
});
check('generic mouse and keyboard need use-case disambiguation',()=>{
 assert.equal(identify('无线鼠标','All').status,'ambiguous');
 assert.equal(identify('无线键盘','All').status,'ambiguous');
 assert.equal(identify('电竞机械键盘','All').rows[0].en,'Gaming Keyboard');
});
check('noise-cancelling audio is not protective earmuffs',()=>{
 assert.ok(identify('降噪蓝牙耳机','All').rows.every(r=>r.en==='Headphones'));
 assert.equal(identify('射击防护耳罩').rows[0].en,'Noise-Cancelling Headphones');
 assert.equal(identify('Samsung 耳机').status,'ambiguous');
 assert.deepEqual(identify('Samsung TWS 真无线耳机').rows[0].rates,[8,8,8]);
});
check('photography tripod excludes picnic product and preserves uncertainty',()=>{
 const result=identify('相机摄影三脚架');assert.ok(result.rows.length);assert.ok(result.rows.every(r=>r.subgroup!=='野餐用品'));
 assert.equal(identify('三脚架').status,'ambiguous');
});
check('same translated name and different Russian paths are never merged',()=>{
 const r=identify('装饰雕像');assert.equal(r.status,'ambiguous');assert.equal(r.rows.length,3);
 assert.deepEqual([...new Set(r.rows.map(x=>x.rates[2]))].sort(),[18,20]);
});
check('unrecognized model cannot silently use previous category',()=>{
 assert.equal(identify('G23 Pro').status,'missing');assert.equal(identify('新商品').status,'empty');assert.equal(identify('不存在的商品xyz').status,'missing');
});
check('search works in Chinese English Russian and retains full IDs',()=>{
 assert.ok(searchCategories(rows,'Mouse Pad').some(r=>r.en==='Mouse Pad'));
 assert.equal(searchCategories(rows,'Игровая мышь Apple')[0].brand,'Apple');
 assert.equal(new Set(searchCategories(rows,'装饰雕像').map(r=>r.id)).size,3);
 assert.equal(searchCategories(rows,'' ).length,0);
});
check('updated imported rate values are used, never hardcoded by name',()=>{
 const memory={...rows[0],id:'new-memory-card',name:'存储卡',en:'Memory Card',ru:'Карта памяти',brand:'All',rates:[3.7,15.25,21.6]};
 const r=identifyCategory([...rows,memory],'闪迪 microSD 256GB 内存卡');assert.equal(r.status,'matched');assert.equal(r.rows[0].id,'new-memory-card');assert.deepEqual(r.rows[0].rates,[3.7,15.25,21.6]);
 const revised=rows.map(r=>r.en==='Gaming Mouse'&&r.brand==='All'?{...r,rates:[1,2,3]}:r);
 assert.deepEqual(identifyCategory(revised,'游戏鼠标','All').rows[0].rates,[1,2,3]);
});
check('changing name, model or rates invalidates old class and price solver',()=>{
 for(const [key,value] of [['name','闪迪内存卡'],['model','different'],['commissionHigh',25],['commissionMode','fixed']]){
  const p=updateProductField(sample(),key,value);assert.equal(p.commissionStatus,'unresolved');assert.equal(calculate(p).ok,false);assert.equal(commissionQuote(p),null);assert.equal(solvePrice(p),null);
 }
 assert.notEqual(updateProductField(sample(),'price',600).commissionStatus,'unresolved');
 assert.equal(calculate(makeProduct()).ok,false);
});
check('old backups keep rates and receive explicit legacy marker',()=>{
 const p=sample();delete p.commissionStatus;delete p.commissionCatalogId;delete p.commissionSource;
 const restored=parseProduct(p);assert.equal(restored.commissionStatus,'legacy');assert.equal(restored.commissionHigh,14.5);
 assert.throws(()=>parseProduct({...sample(),commissionStatus:'verified-by-ai'}));
});
check('commission preview and cost ledger agree at every RUB boundary',()=>{
 for(const [price,rate] of [[1500,12],[1500.01,17],[5000,17],[5000.01,25]]){
  const p={...sample(),currency:'RUB',price,fx:10.123456,commissionMid:17,commissionHigh:25};const q=commissionQuote(p),r=calculate(p);
  assert.equal(q.rate,rate);assert.equal(r.ok,true);assert.equal(q.rub,price);assert.equal(q.value,r.lines.find(x=>x.name==='销售佣金').value);
 }
});
check('discount and alternative fee basis choose the resulting price tier',()=>{
 const p={...sample(),currency:'RUB',price:6000,fx:10,commissionMid:17,commissionHigh:25,discount:25};
 assert.equal(commissionQuote(p).rub,4500);assert.equal(commissionQuote(p).rate,17);
 assert.equal(commissionQuote({...p,discount:75}).rate,12);
 assert.equal(commissionQuote({...p,discount:0,subsidy:150,commissionBase:'buyer'}).rate,17);
 assert.equal(commissionQuote({...p,discount:0,subsidy:150,commissionBase:'seller'}).rate,25);
});
check('preview works before logistics entry and honours actual zero / RUB overrides',()=>{
 const p={...sample(),purchase:null,weight:null};assert.ok(commissionQuote(p));assert.equal(calculate(p).ok,false);
 for(const o of [{amount:0,currency:'CNY'},{amount:550,currency:'RUB'}]){const q={...sample(),feeOverrides:{'销售佣金':o}};assert.equal(commissionQuote(q).value,calculate(q).lines.find(x=>x.name==='销售佣金').value);assert.equal(commissionQuote(q).actual,true)}
 for(const patch of [{fx:0},{price:null},{discount:100},{commissionHigh:101},{subsidy:1000},{compensation:Infinity},{compensation:1}])assert.equal(commissionQuote({...sample(),...patch}),null);
});
console.log(`${count} category and commission checks passed`);
