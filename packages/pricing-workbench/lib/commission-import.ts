import type {WorkBook,WorkSheet,CellObject} from 'xlsx';

export type Category={id:string;name:string;ru:string;en:string;group:string;groupRu:string;subgroup:string;subgroupRu:string;brand:string;rates:number[]};
export type CatalogMeta={filename:string;effectiveDate:string;importedAt:string;sha256:string;sheet:string;headerNote:string};
export type RateUnit='format'|'fraction'|'percent';
const label=(v:unknown)=>String(v??'').replace(/\s+/g,' ').trim();
function address(row:number,col:number){let letters='';for(let n=col+1;n>0;n=Math.floor((n-1)/26))letters=String.fromCharCode(65+(n-1)%26)+letters;return letters+(row+1);}
function cell(sheet:WorkSheet,row:number,col:number):CellObject|undefined{return sheet[address(row,col)];}
function rate(c:CellObject|undefined,unit:RateUnit,row:number):number{
 if(!c||c.t==='e'||c.f)throw Error(`第${row+1}行佣金缺失、错误或包含公式；请使用有确定数值的费率表。`);
 const str=label(c.v),hasPercent=str.endsWith('%');
 const v=typeof c.v==='number'?c.v:Number(str.replace(/%$/,''));
 if(str===''||!Number.isFinite(v)||!['n','s'].includes(c.t))throw Error(`第${row+1}行佣金不是有效数字。`);
 let result:number;
 if(hasPercent)result=v;
 else if(typeof c.z==='string'&&c.z.replace(/"[^"]*"|\\./g,'').includes('%'))result=v*100;
 else if(v===0)result=0;
 else if(unit==='fraction')result=v*100;
 else if(unit==='percent')result=v;
 else throw Error(`第${row+1}行费率没有百分号格式，无法区分0.5与0.5%。请选择该文件的数值口径后重新读取。`);
 if(result<0||result>100)throw Error(`第${row+1}行佣金超出0–100%，请检查数值口径。`);
 return Number(result.toPrecision(12));
}

// Only the known full China/HK realFBS schema is accepted. FBP columns, broad
// category summaries and unexpected threshold formats are never guessed.
export function parseCommissionWorkbook(book:WorkBook,unit:RateUnit='format'){
 const matches:{sheet:WorkSheet;name:string;row:number;type:number;group:number;subgroup:number;brand:number;fees:number[]}[]=[];
 for(const name of book.SheetNames){
  const sheet=book.Sheets[name];
  for(let r=0;r<50;r++){
   const values=Array.from({length:60},(_,c)=>label(cell(sheet,r,c)?.v));
   const type=values.indexOf('DescriptiveType'),group=values.indexOf('MP Category'),subgroup=values.indexOf('DescriptiveCategory3'),brand=values.indexOf('Brand');
   if(type<0||group<0||subgroup<0||brand<0)continue;
   if(values[type+1]!=='ZH'||values[type+2]!=='EN'||values[group+1]!=='ZH'||values[subgroup+1]!=='ZH')throw Error('已找到商品类型表，但语言列结构有变化，未导入。');
   const headers=['0-1500','1500.01-5000','5000.01+'];
   const fees=headers.map(h=>{
    const cols=values.flatMap((v,c)=>v.replace(/\s+/g,'').startsWith('RFBS->'+h+'->')?[c]:[]);
    if(cols.length>1)throw Error('同一realFBS档位出现多列，无法确定应采用哪一列。');
    return cols[0]??-1;
   });
   if(fees.some(c=>c<0))throw Error('realFBS佣金档位与本工具的1500/5000卢布结构不一致，请手动核对新规则。');
   matches.push({sheet,name,row:r,type,group,subgroup,brand,fees});break;
  }
 }
 if(matches.length!==1)throw Error(matches.length?'文件包含多个商品类型表，无法确定应使用哪一份。':'未找到中国/香港商品类型realFBS表；请从官方佣金页下载完整XLSX文件。');
 const m=matches[0];if(m.sheet['!fullref']&&m.sheet['!fullref']!==m.sheet['!ref'])throw Error('表格超过20,000行读取范围，未部分导入。');
 const end=Number((m.sheet['!ref']||'A1').split(':').pop()!.match(/\d+$/)?.[0]||0);
 if(end>20000)throw Error('表格超过20,000行，未导入。');
 const rows=new Map<string,Category>();let duplicates=0;
 for(let r=m.row+1;r<end;r++){
  const name=label(cell(m.sheet,r,m.type+1)?.v),type=label(cell(m.sheet,r,m.type)?.v);
  if(!name&&!type&&m.fees.every(c=>!cell(m.sheet,r,c)))continue;
  if(!name||!type)throw Error(`第${r+1}行缺少商品类型，未导入。`);
  const brand=label(cell(m.sheet,r,m.brand)?.v),group=label(cell(m.sheet,r,m.group+1)?.v);
  const groupRu=label(cell(m.sheet,r,m.group)?.v),subgroup=label(cell(m.sheet,r,m.subgroup+1)?.v),subgroupRu=label(cell(m.sheet,r,m.subgroup)?.v);
  if(!brand||!group||!groupRu||!subgroupRu)throw Error(`第${r+1}行缺少品牌范围或分类路径，未导入。`);
  const key=JSON.stringify([type,subgroupRu,groupRu,brand]);
  const item={id:key,name,ru:type,en:label(cell(m.sheet,r,m.type+2)?.v),brand,group,groupRu,subgroup,subgroupRu,rates:m.fees.map(c=>rate(cell(m.sheet,r,c),unit,r))};
  const existing=rows.get(key);
  if(existing&&existing.rates.some((v,i)=>v!==item.rates[i]))throw Error(`第${r+1}行与同商品类型及品牌的费率冲突，未导入。`);
  if(existing)duplicates++;else rows.set(key,item);
 }
 if(!rows.size)throw Error('表格没有可用的商品类型费率。');
 const notes=[];for(let r=0;r<m.row;r++)for(let c=0;c<30;c++){const v=label(cell(m.sheet,r,c)?.v);if(v)notes.push(v);}
 return {rows:[...rows.values()],sheet:m.name,duplicates,headerNote:notes.join('；').slice(0,500)};
}

export function validateCatalog(value:unknown):{rows:Category[];meta:CatalogMeta}{
 const v=value as {rows:Category[];meta:CatalogMeta};
 if(!v||!Array.isArray(v.rows)||!v.rows.length||v.rows.length>20000||!v.meta)throw Error('佣金表缓存格式无效');
 for(const row of v.rows){if(!row||['id','name','ru','en','brand','group','groupRu','subgroup','subgroupRu'].some(k=>typeof row[k as keyof Category]!=='string'||String(row[k as keyof Category]).length>1500)||!Array.isArray(row.rates)||row.rates.length!==3||row.rates.some(x=>typeof x!=='number'||!Number.isFinite(x)||x<0||x>100))throw Error('佣金表缓存数据无效');}
 for(const key of ['filename','effectiveDate','importedAt','sha256','sheet','headerNote'] as const)if(typeof v.meta[key]!=='string'||v.meta[key].length>1000)throw Error('佣金表来源记录无效');
 return v;
}
