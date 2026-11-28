"use client";
import {useRef,useState} from 'react';
import {Upload,RefreshCw} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '@/components/ui/select';
import {parseCommissionWorkbook,type RateUnit,type CatalogMeta,type Category} from '@/lib/commission-import';
import {toast} from 'sonner';

export function CommissionImport({onApply}:{onApply:(rows:Category[],meta:CatalogMeta)=>void}){
 const [unit,setUnit]=useState<RateUnit>('format'),[date,setDate]=useState(''),[busy,setBusy]=useState(false);
 const [preview,setPreview]=useState<ReturnType<typeof parseCommissionWorkbook>&{filename:string;hash:string}|null>(null);
 const [error,setError]=useState('');const ref=useRef<HTMLInputElement>(null);
 async function read(file:File){
  setBusy(true);setPreview(null);setError('');
  try{
   if(!/\.xlsx$/i.test(file.name))throw Error('请选择官方导出的.xlsx文件。');
   if(file.size>6000000)throw Error('文件超过6MB，请核对是否为官方商品类型佣金表。');
   const bytes=await file.arrayBuffer();const xlsx=await import('xlsx');
   const book=xlsx.read(bytes,{type:'array',cellNF:true,sheetRows:20000,cellFormula:true});
   const result=parseCommissionWorkbook(book,unit);
   const digest=await crypto.subtle.digest('SHA-256',bytes);const hash=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
   setPreview({...result,filename:file.name,hash});
  }catch(e){setError((e as Error).message||'佣金表读取失败，当前费率未改变。');}
  finally{setBusy(false);}
 }
 const validDate=/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&date<=new Date().toISOString().slice(0,10);
 return <details className="commission-import"><summary>导入最新官方佣金表（XLSX）<Upload size={16}/></summary><p className="note">从官方页面下载中国/香港卖家完整表，再在此导入。文件仅在浏览器内解析；不会自动证明其适用于你的店铺。新格式、缺失费率和冲突记录会停止导入。</p><div className="fields inner"><label className="field"><span>无百分号格式的数值口径</span><Select value={unit} onValueChange={v=>{setUnit(v as RateUnit);setPreview(null);}}><SelectTrigger className="choice" aria-label="费率数值口径"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="format">只信任单元格百分号格式</SelectItem><SelectItem value="fraction">0.12 表示 12%</SelectItem><SelectItem value="percent">12 表示 12%</SelectItem></SelectContent></Select></label><label className="field"><span>该表生效日期（核对文件后填写）</span><Input type="date" aria-label="佣金表生效日期" max={new Date().toISOString().slice(0,10)} value={date} onChange={e=>setDate(e.target.value)}/></label></div><div className="button-row inner"><Button variant="outline" disabled={busy} onClick={()=>ref.current?.click()}>{busy?<RefreshCw className="spin" size={16}/>:<Upload size={16}/>}选择并检查 XLSX</Button></div><input hidden ref={ref} type="file" accept=".xlsx" onChange={e=>{const f=e.target.files?.[0];if(f)void read(f);e.target.value='';}}/>{error&&<div className="web-result warning" role="alert">{error}</div>}{preview&&<div className="web-result"><strong>{preview.filename}</strong><p>{preview.sheet} · {preview.rows.length.toLocaleString()} 个商品类型 · 合并 {preview.duplicates} 条相同重复记录</p>{preview.headerNote&&<p>原文件表头：{preview.headerNote}</p>}<small>文件指纹 SHA-256：{preview.hash.slice(0,16)}…</small><ul className="issue-list">{preview.rows.slice(0,3).map((r,i)=><li key={i}>{r.name} · {r.brand}：{r.rates.join(' / ')}%（{r.subgroupRu}）</li>)}</ul><Button disabled={!validDate} onClick={()=>{onApply(preview.rows,{filename:preview.filename,effectiveDate:date,importedAt:new Date().toISOString(),sha256:preview.hash,sheet:preview.sheet,headerNote:preview.headerNote});setPreview(null);toast.success('佣金目录已更新；选择具体商品类型后才会应用费率')}}>使用这份佣金目录</Button>{!validDate&&<small>请先填写不晚于今天的生效日期；未来生效表暂不应用。</small>}</div>}</details>;
}
