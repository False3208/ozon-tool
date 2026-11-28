"use client";
import {useDeferredValue,useEffect,useMemo,useRef,useState} from 'react';
import {Search,RefreshCw} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {identifyCategory,searchCategories} from '@/lib/category-match';
import {commissionQuote,money,type Product} from '@/lib/pricing';
import type {Category,CatalogMeta} from '@/lib/commission-import';

type Props={product:Product;rows:Category[];meta:CatalogMeta|null;loading:boolean;onRetry:()=>void;onSelect:(row:Category)=>void;onName:(name:string)=>void;onInvalidate:()=>void;onSources:()=>void};
export function CategoryPicker({product:p,rows,meta,loading,onRetry,onSelect,onName,onInvalidate,onSources}:Props){
 const [query,setQuery]=useState(''),[brand,setBrand]=useState('auto'),[expanded,setExpanded]=useState(false);
 useEffect(()=>{setQuery('');setBrand('auto');setExpanded(false)},[p.id,p.name,p.model]);
 const description=useDeferredValue(`${p.name} ${p.model}`),search=useDeferredValue(query);
 const match=useMemo(()=>identifyCategory(rows,description,brand),[rows,description,brand]);
 const brands=useMemo(()=>[...new Set(rows.map(v=>v.brand))].filter(v=>v!=='All').sort(),[rows]);
 const manualResults=useMemo(()=>searchCategories(rows,search,60),[rows,search]);
 const quote=commissionQuote(p),matches=query.trim()?manualResults:match.rows;
 const visible=expanded?matches:matches.slice(0,6);
 const pending=p.commissionStatus==='unresolved';
 const automaticContext=useRef<{key:string;rows:Category[]}|null>(null);
 useEffect(()=>{
  if(loading||!rows.length||description!==`${p.name} ${p.model}`)return;
  const key=JSON.stringify([p.id,p.name,p.model,brand]);
  if(automaticContext.current?.key===key&&automaticContext.current.rows===rows)return;
  automaticContext.current={key,rows};
  // Explicit directory/manual selections survive re-renders and reopening.
  // Fee edits alone must not cause the directory to overwrite the user's rates.
  if((p.commissionStatus==='unresolved'||p.commissionStatus==='legacy')&&match.status==='matched')
   onSelect(match.rows[0]);
 },[loading,rows,description,p.id,p.name,p.model,p.commissionStatus,brand,match,onSelect]);
 return <div className="category-picker">
  <div className={'category-current '+(pending?'is-pending':'')}>
   <div><span>{pending?'佣金待确认':'当前已选类目'}</span><strong>{p.category}</strong></div>
   <span className="tag amber">{p.commissionStatus==='catalog'?'已选目录条目':p.commissionStatus==='manual'?'手动费率':p.commissionStatus==='legacy'?'旧方案 / 示例':'待选择'}</span>
  </div>
  <label className="field"><span>输入商品名称，识别具体类型</span><Input aria-label="输入商品识别类目" value={p.name} maxLength={500} placeholder="例如：绿联 USB 读卡器、游戏鼠标、鼠标垫" onChange={e=>onName(e.target.value)}/><small>与上方商品名称同步。请写清用途、配件或套装；仅凭型号无法保证识别。</small></label>
  <div className="category-controls"><label className="field"><span>商品自身品牌</span><select className="native-select" aria-label="佣金适用品牌" value={brand} onChange={e=>{setBrand(e.target.value);onInvalidate()}}><option value="auto">从名称识别 / 待确定</option><option value="All">其他品牌（All 通用费率）</option>{brands.map(b=><option key={b} value={b}>{b}</option>)}</select></label><span className="note">明确匹配时自动应用，可在下方自行更换。</span></div>
  {loading?<p className="note" role="status">正在载入商品类型和费率目录…</p>:!rows.length?<div className="category-message"><p>目录未能载入，可重试或使用后台手动费率。</p><Button variant="outline" size="sm" onClick={onRetry}><RefreshCw size={14}/>重试载入</Button></div>:<p className="category-message" role="status">{match.message}</p>}
  <label className="field category-search"><span><Search size={14}/> 更换类目 / 搜索完整目录</span><Input aria-label="搜索并更换佣金类目" placeholder="中文、英文、俄文类型或分类路径" value={query} maxLength={300} onChange={e=>{setQuery(e.target.value);setExpanded(false)}}/></label>
  {query.trim()&&<p className="note">目录搜索结果需自行核对品牌与路径，最多展示60项。</p>}
  <div className="category-options" aria-label="可选择的商品类目">
   {visible.map(row=><button type="button" disabled={loading||(query.trim()?search!==query:description!==`${p.name} ${p.model}`)} className={'category-option '+(p.commissionCatalogId===row.id&&!pending?'selected':'')} key={row.id} onClick={()=>onSelect(row)} aria-label={`选择 ${row.name} ${row.brand} ${row.subgroup} ${row.group}`}>
    <span className="category-option-title"><b>{row.name}</b><em>{row.brand==='All'?'All · 通用':row.brand}</em></span>
    <span>{row.group} → {row.subgroup}</span><small>{row.ru} · {row.subgroupRu} / {row.groupRu}</small>
    <span className="category-rate-row"><b>{row.rates[0]}%</b><b>{row.rates[1]}%</b><b>{row.rates[2]}%</b></span>
    <span className="category-rate-row"><small>≤1,500 RUB</small><small>1,500.01–5,000 RUB</small><small>&gt;5,000 RUB</small></span>
   </button>)}
  </div>
  {matches.length>6&&<button className="link-button inner" onClick={()=>setExpanded(v=>!v)}>{expanded?'收起候选':`查看全部 ${matches.length} 个候选`}</button>}
  {query.trim()&&!matches.length&&<p className="note">没有匹配的目录条目。可换关键词或导入现行表；不会自动采用大类费率。</p>}
  <div className="category-source"><strong>{meta?`当前目录：${meta.filename} · 填报生效日 ${meta.effectiveDate}`:'当前目录：2025-12-01 历史中国/香港 realFBS 表'}</strong><p>{rows.length.toLocaleString()} 条记录。自动匹配不代表平台审核结果；历史表不是现行费率证明。以 Seller 后台实际商品类型、品牌和生效日为准。</p><button className="link-button" onClick={onSources}>导入现行官方表 / 核对来源 →</button></div>
  {!pending&&<p className="note category-applied-source">已应用费率来源：{p.commissionSource||'旧方案未记录目录来源，请重新选择或录入后台费率。'}</p>}
  {quote?<div className="commission-preview" aria-live="polite"><div><span>{p.commissionBase==='seller'?'卖家折后计费金额':'买家实付计费金额'}</span><strong>{money(quote.rub,'RUB')}</strong><small>{quote.tier} · {quote.rate}%</small></div><div><span>{quote.actual?'计入利润的账单佣金':'本单佣金预算'}</span><strong>{money(quote.value)}</strong><small>{quote.actual?`账单覆盖生效，目录预算 ${money(quote.planned)}`:`${money(quote.base)} × ${quote.rate}%`}</small></div></div>:<p className="note">{pending?'尚未应用类目或手动费率，佣金和利润暂不计算。':'填写有效售价、汇率及优惠后显示本单佣金。'}</p>}
 </div>;
}

export function ManualCommission({product:p,onApply}:{product:Product;onApply:(category:string,source:string)=>void}){
 const [name,setName]=useState(''),[source,setSource]=useState('');
 useEffect(()=>{setName('');setSource('')},[p.id,p.name,p.model]);
 const valid=[p.commissionLow,p.commissionMid,p.commissionHigh].every(v=>Number.isFinite(v)&&v>=0&&v<=100);
 return <details className="manual-commission"><summary>使用 Seller 后台手动费率</summary><p className="note">在上方填写计费方式和费率，再记录后台商品类型与来源。目录缺失或店铺费率不同时使用；不会标记为已自动核验。</p><div className="fields inner"><label className="field"><span>后台具体商品类型 / 分类路径</span><Input aria-label="手动佣金商品类型" value={name} maxLength={500} onChange={e=>setName(e.target.value)} placeholder="请勿只填品牌名称"/></label><label className="field"><span>来源记录（含生效日期）</span><Input aria-label="手动佣金来源记录" value={source} maxLength={1000} onChange={e=>setSource(e.target.value)} placeholder="后台费率 / 官方文件，适用日期"/></label></div><Button className="inner" variant="outline" disabled={!name.trim()||!source.trim()||!valid} onClick={()=>onApply(name.trim(),source.trim())}>采用以上手动费率</Button></details>;
}
