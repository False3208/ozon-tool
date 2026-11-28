import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as X from 'xlsx';
import {parseCommissionWorkbook,validateCatalog} from '../lib/commission-import.ts';
let count=0;function check(name,fn){fn();count++;console.log('PASS',name)}
const header=['DescriptiveType','ZH','EN','DescriptiveCategory3','ZH','EN','MP Category','ZH','EN','Brand','RFBS -> 0 - 1500 -> Тариф, %','RFBS -> 1500.01 - 5000 -> Тариф, %','RFBS -> 5000.01+ -> Тариф, %','FBP -> 0 - 1500 -> Тариф, %'];
const row=['type','商品','Product','subgroup','细类','Subgroup','group','大类','Group','All',.12,.145,.2,.1];
function workbook(rows=[row],format='0.00%'){
 const s=X.utils.aoa_to_sheet([header,...rows]);for(let r=1;r<=rows.length;r++)for(const c of [10,11,12]){const cell=s[X.utils.encode_cell({r,c})];if(cell&&format)cell.z=format;}
 return {SheetNames:['Full ChinaHK'],Sheets:{'Full ChinaHK':s}};
}
check('real XLSX serialization preserves formatted percentage and RFBS selection',()=>{
 const bytes=X.write(workbook(),{bookType:'xlsx',type:'array'}),book=X.read(bytes,{type:'array',cellNF:true,sheetRows:20000});
 assert.deepEqual(parseCommissionWorkbook(book).rows[0].rates,[12,14.5,20]);
});
check('no-format percentage ambiguity requires explicit choice',()=>{
 const w=workbook([row],null);assert.throws(()=>parseCommissionWorkbook(w),/数值口径/);
 assert.deepEqual(parseCommissionWorkbook(w,'fraction').rows[0].rates,[12,14.5,20]);
 assert.deepEqual(parseCommissionWorkbook(w,'percent').rows[0].rates,[.12,.145,.2]);
 const s=workbook([[...row.slice(0,10),'0.5%','12%','20%']],null);assert.deepEqual(parseCommissionWorkbook(s).rows[0].rates,[.5,12,20]);
});
check('formula, missing tariff, new thresholds and duplicates fail closed',()=>{
 const formula=workbook();formula.Sheets['Full ChinaHK'].K2.f='1/10';assert.throws(()=>parseCommissionWorkbook(formula),/公式/);
 const missing=workbook();delete missing.Sheets['Full ChinaHK'].L2;assert.throws(()=>parseCommissionWorkbook(missing),/缺失/);
 const changed=workbook();changed.Sheets['Full ChinaHK'].L1.v='RFBS -> 1500.01 - 6000 -> Тариф, %';assert.throws(()=>parseCommissionWorkbook(changed),/档位/);
 const duplicate=workbook();duplicate.Sheets['Full ChinaHK'].N1.v=header[10];assert.throws(()=>parseCommissionWorkbook(duplicate),/多列/);
});
check('same Chinese name in distinct Russian classifications remains distinct',()=>{
 const other=[...row];other[3]='another Russian subgroup';other[12]=.3;
 const p=parseCommissionWorkbook(workbook([row,other]));assert.equal(p.rows.length,2);assert.notEqual(p.rows[0].id,p.rows[1].id);assert.equal(p.rows[1].rates[2],30);
});
check('identical full identities merge only with equal rates',()=>{
 const equal=parseCommissionWorkbook(workbook([row,row]));assert.equal(equal.rows.length,1);assert.equal(equal.duplicates,1);
 const conflict=[...row];conflict[12]=.3;assert.throws(()=>parseCommissionWorkbook(workbook([row,conflict])),/冲突/);
});
check('truncation and multiple full tables cannot partially update catalog',()=>{
 const w=workbook();w.Sheets['Full ChinaHK']['!fullref']='A1:N25000';assert.throws(()=>parseCommissionWorkbook(w),/未部分导入/);
 const two=workbook();two.SheetNames.push('Another');two.Sheets.Another=two.Sheets['Full ChinaHK'];assert.throws(()=>parseCommissionWorkbook(two),/多个/);
});
check('built-in source retains 18% and 20% same-name records',()=>{
 const rows=JSON.parse(readFileSync(new URL('../public/data/commissions.json',import.meta.url),'utf8'));assert.equal(rows.length,10789);
 const names=rows.filter(x=>x.name==='装饰雕像'&&x.brand==='All');assert.deepEqual([...new Set(names.map(x=>x.rates[2]))].sort(),[18,20]);
 assert.equal(new Set(rows.map(x=>x.id)).size,rows.length);
 const meta={filename:'source.xlsx',effectiveDate:'2025-12-01',importedAt:'2026-09-18',sha256:'test',sheet:'Full ChinaHK',headerNote:''};assert.equal(validateCatalog({rows,meta}).rows.length,10789);
 assert.throws(()=>validateCatalog({rows:[{...rows[0],rates:['12',14,20]}],meta}));
});
console.log(`${count} commission import checks passed`);
