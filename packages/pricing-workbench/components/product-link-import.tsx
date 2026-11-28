"use client";
import {useEffect,useMemo,useRef,useState} from 'react';
import {Link2,RefreshCw,ArrowRight,Upload,AlertCircle,CheckCircle2} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {toast} from 'sonner';
import {parseProductPage,parseProductText,selectPurchase,type ProductSource} from '@/lib/product-source';
import {sourceUrl,shareTitle} from '@/lib/source-reader';
import {identifyCategory} from '@/lib/category-match';
import {importSourceProduct,sourceRecommendation} from '@/lib/import-product';
import {money,type Product} from '@/lib/pricing';
import type {Category,CatalogMeta} from '@/lib/commission-import';

const template='商品名称：\n品牌：\n所选规格：\nSKU：\n采购价： 元\n起订量： 件\n包装重量： kg\n包装长： cm\n包装宽： cm\n包装高： cm\n供应商：';
const productTemplate=(value:ProductSource)=>`商品名称：${value.title}\n品牌：${value.brand}\n所选规格：\nSKU：\n采购价： 元\n起订量： 件\n包装重量： kg\n包装长： cm\n包装宽： cm\n包装高： cm\n供应商：${value.offers[0]?.seller||''}`;
type Props={product:Product;rows:Category[];meta:CatalogMeta|null;loadingCatalog:boolean;onImport:(p:Product)=>void;onEdit:(key:keyof Product,value:any)=>void;onPrice:(cny:number)=>void;onCategory:()=>void};
export function ProductLinkImport({product:p,rows,meta,loadingCatalog,onImport,onEdit,onPrice,onCategory}:Props){
 const [url,setUrl]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[code,setCode]=useState(''),[data,setData]=useState<ProductSource|null>(null),[selected,setSelected]=useState(''),[quantity,setQuantity]=useState(1),[price,setPrice]=useState<number|null>(null),[confirmed,setConfirmed]=useState(false),[paste,setPaste]=useState(template),[fallback,setFallback]=useState(false),[expanded,setExpanded]=useState(true);
 const abort=useRef<AbortController|null>(null),file=useRef<HTMLInputElement>(null),requestId=useRef(0),latest=useRef(p);
 const [resolvedUrl,setResolvedUrl]=useState('');
 useEffect(()=>{latest.current=p},[p]);
 useEffect(()=>()=>{requestId.current++;abort.current?.abort()},[]);
 function cancelRead(){requestId.current++;abort.current?.abort();setBusy(false);setError('');setCode('')}
 const recommendation=useMemo(()=>sourceRecommendation(p),[p]);
 useEffect(()=>{if(p.sourceMethod&&p.price===null&&recommendation.cny!==null)onPrice(recommendation.cny)},[p.id,p.sourceUrl,p.price,recommendation.cny,onPrice]);
 const selectedOffer=data?.offers.find(x=>x.id===selected);
 const categoryPreview=useMemo(()=>data&&rows.length?identifyCategory(rows,`${data.title} ${data.model}`,data.brand?rows.find(x=>x.brand.toLowerCase()===data.brand.toLowerCase())?.brand||'All':'auto'):null,[data,rows]);
 let purchaseError='';if(selectedOffer){try{selectPurchase(selectedOffer,quantity,price)}catch(e){purchaseError=(e as Error).message}}
 function receive(value:ProductSource){
  setData(value);setResolvedUrl(value.url);setPaste(productTemplate(value));setError('');setCode('');setPrice(null);setConfirmed(false);setExpanded(true);const only=value.offers.length===1?value.offers[0]:null;setSelected(only?.id||'');
  // Only a single exact, current CNY offer with explicit quantity eligibility
  // can enter the calculator without another SKU selection.
  if(only&&only.kind==='exact'&&only.minQuantity!==null&&value.title&&rows.length){
   try{selectPurchase(only,quantity);const next=importSourceProduct(latest.current,value,only,quantity,rows,meta);onImport(next);toast.success('单一明确报价已导入；缺失费用仍需补齐。')}catch{/* Show SKU/quantity issues in the review form. */}
  }
 }
 async function read(){
  const id=++requestId.current;setError('');setCode('');setData(null);setResolvedUrl('');setBusy(true);setPaste(template.replace('商品名称：','商品名称：'+shareTitle(url)));abort.current?.abort();const controller=new AbortController();abort.current=controller;const timer=setTimeout(()=>controller.abort(),30000);
  try{sourceUrl(url);const r=await fetch('/api/product-source',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url}),signal:controller.signal});const v=await r.json() as {ok:boolean;code?:string;message?:string;resolvedUrl?:string;product?:ProductSource};if(id!==requestId.current)return;if(!r.ok||!v.ok||!v.product){setCode(v.code||'unavailable');if(v.resolvedUrl)setResolvedUrl(sourceUrl(v.resolvedUrl).href);throw Error(v.message||'未取得商品数据。')}receive(v.product)}catch(e){if(id===requestId.current)setError((e as Error).name==='AbortError'?'本次读取已超时或被取消，没有采用新采购价。':(e as Error).message)}finally{clearTimeout(timer);if(id===requestId.current)setBusy(false)}
 }
 function apply(){if(!data||!selectedOffer)return;try{onImport(importSourceProduct(p,data,selectedOffer,quantity,rows,meta,price));setExpanded(false);toast.success('采购信息已导入，类目已匹配或列为待确认。')}catch(e){toast.error((e as Error).message)}}
 function input(key:'weight'|'length'|'width'|'height'|'importTax'|'chinaTax',label:string,unit:string){return <label className="field"><span>{label}</span><div className="number-input"><Input aria-label={'链接商品'+label} type="number" min="0" step="any" value={p[key]??''} onChange={e=>onEdit(key,e.target.value===''?null:Number(e.target.value))}/><b>{unit}</b></div></label>}
 let original='';try{original=sourceUrl(resolvedUrl||url).href}catch{}
 return <section className="panel product-import" id="product-link-import">
  <div className="panel-heading"><div><h2><Link2 size={19}/>从采购链接开始定价</h2><p className="note">读取商品 → 核对规格与采购量 → 匹配佣金 → 计算目标售价</p></div><span className="tag amber">公开页读取 · 不绕过登录验证</span></div>
  <form className="product-url-row" onSubmit={e=>{e.preventDefault();void read()}}><Input aria-label="自动分析采购商品链接" placeholder="粘贴1688、京东、淘宝、天猫商品链接或分享文案" value={url} maxLength={6000} disabled={busy} onChange={e=>{setUrl(e.target.value);setResolvedUrl('');setData(null);setError('');setSelected('')}}/><Button type="submit" disabled={busy||!url.trim()}>{busy?<RefreshCw size={17} className="spin"/>:<Link2 size={17}/>}读取并分析</Button></form>
  <p className="note">支持直接粘贴完整1688分享文案或 qr.1688.com 短链，会继续解析商品网址。可读取公开结构化资料及1688移动页数据；登录限制或页面未公开的SKU价格仍需核实。</p>
  {error&&<div className="import-error" role="alert"><AlertCircle size={19}/><div><strong>{code==='auth_required'?'链接已支持，但来源需要验证':'本次未取得有效商品数据'}</strong><p>{error}</p>{original&&<a href={original} target="_blank" rel="noopener noreferrer" className="outlink">打开原商品页 ↗</a>}<button className="link-button" onClick={()=>setFallback(true)}>导入已打开页面的商品资料</button><small>没有读取成功时，当前计算方案保持不变。网站不会替你跳过验证码，也不会生成虚构的采购价格。</small></div></div>}
  <details open={fallback} onToggle={e=>setFallback(e.currentTarget.open)}><summary>页面需要登录？导入已有商品资料 <Upload size={16}/></summary><p className="note">可以上传保存的HTML或Schema.org商品JSON；也可粘贴所选规格的资料。文件只在本机解析，不执行网页脚本。粘贴内容请保留字段名和单位；不要上传账号、Cookie或订单个人信息。</p><div className="button-row inner"><Button variant="outline" onClick={()=>file.current?.click()}><Upload size={15}/>导入 HTML / JSON</Button><button className="link-button" onClick={()=>setPaste(data?productTemplate(data):template.replace('商品名称：','商品名称：'+shareTitle(url)))}>使用填写模板</button></div><input ref={file} type="file" accept=".html,.htm,.json,text/html,application/json" hidden onChange={async e=>{const f=e.target.files?.[0];if(!f)return;cancelRead();try{if(f.size>2500000)throw Error('文件不能超过2.5 MB。');receive(parseProductPage(await f.text(),resolvedUrl||url,'uploaded-page'))}catch(error){setError((error as Error).message)}e.target.value=''}}/><textarea aria-label="粘贴所选商品资料" className="record-notes product-paste" maxLength={30000} value={paste} onChange={e=>setPaste(e.target.value)}/><Button variant="outline" onClick={()=>{cancelRead();try{receive(parseProductText(paste,resolvedUrl||url))}catch(e){setError((e as Error).message)}}}>解析资料</Button></details>
  {data&&<div className="product-source-review"><div className="panel-heading"><div><h2>{data.title||'商品名称待补充'}</h2><p className="note">{data.platform} · {data.method==='public-page'?'公开页读取':data.method==='uploaded-page'?'本机文件导入':'用户粘贴资料'} · {new Date(data.fetchedAt).toLocaleString('zh-CN')}</p></div><Button variant="ghost" onClick={()=>setExpanded(v=>!v)}>{expanded?'收起':'查看提取资料'}</Button></div><p className="note">{data.message} <a href={data.url} target="_blank" rel="noopener noreferrer" className="outlink">打开已解析的商品详情 ↗</a></p>{expanded&&<>
   {categoryPreview&&<p className="note">{categoryPreview.status==='matched'?`识别商品类型：${categoryPreview.rows[0].name}（佣金按当前导入表匹配，现行费率仍需核验）`:categoryPreview.status==='ambiguous'?'存在多个商品类型，采用采购信息后需选择具体类目。':'暂未唯一匹配商品类目，采用采购信息后可搜索选择。'}</p>}
   {!!data.referencePrices?.length&&<div className="readiness-message"><strong>页面展示价格 · 不自动计入采购成本</strong>{data.referencePrices.map((v,i)=><p key={i}>{money(v.amount)} · {v.minQuantity!==null?`${v.minQuantity} 件起 · `:''}{v.caption}</p>)}<small>请选择下方具体款式，再核实该款的采购单价及起订量。活动最低价不能代表所有规格。</small></div>}
   <div className="fields"><label className="field"><span>商品名称（可修正）</span><Input aria-label="导入商品名称" value={data.title} maxLength={500} onChange={e=>{setData({...data,title:e.target.value});setConfirmed(false)}}/></label><label className="field"><span>品牌（请填商品自身品牌）</span><Input aria-label="导入商品品牌" value={data.brand} maxLength={200} onChange={e=>{setData({...data,brand:e.target.value});setConfirmed(false)}}/></label></div>
   <label className="field inner"><span>规格 / 报价（选择具体SKU，不自动取最低价）</span><select className="native-select" aria-label="选择商品SKU报价" value={selected} onChange={e=>{setSelected(e.target.value);setPrice(null);setConfirmed(false)}}><option value="">请选择具体规格报价</option>{data.offers.map(o=><option key={o.id} value={o.id}>{o.label.slice(0,90)} {o.sku?`[${o.sku}]`:''} · {o.price??'待确认'}{o.kind==='range'?`–${o.highPrice??'?'}`:''} {o.currency||'币种未标注'} · {o.minQuantity??'?'}件起</option>)}</select></label>
   {!data.offers.length&&<p className="note bad">没有可用报价。请通过上方资料模板补充所选规格、人民币单价和起订量。</p>}
   <div className="fields inner"><label className="field"><span>本次采购数量</span><Input aria-label="本次采购数量" type="number" min="1" max="100000" step="1" value={quantity} onChange={e=>{setQuantity(Number(e.target.value));setConfirmed(false)}}/><small>你的接单后采购模式通常为1件；批发价需满足对应数量。</small></label><label className="field"><span>核实后的采购单价 CNY（选填）</span><Input aria-label="核实采购单价" type="number" min="0" step="any" value={price??''} placeholder="留空使用所选明确人民币报价" onChange={e=>{setPrice(e.target.value===''?null:Number(e.target.value));setConfirmed(false)}}/><small>每个将要上架的销售单位价格；套装不自动拆算。</small></label></div>
   {selectedOffer&&<p className="note">报价依据：{selectedOffer.basis} · {selectedOffer.seller||'供应商未识别'} · {selectedOffer.availability||'库存待确认'}{selectedOffer.maxQuantity!==null?` · 最多${selectedOffer.maxQuantity}件`:''}</p>}
   {purchaseError&&<p className="note bad" role="status">{purchaseError}</p>}
   <ul className="issue-list">{data.warnings.map(w=><li key={w}>{w}</li>)}</ul>
   {data.observations.length>0&&<details><summary>提取到的商品属性</summary><dl className="source-observations">{data.observations.map((x,i)=><div key={i}><dt>{x.name}</dt><dd>{x.value}</dd></div>)}</dl></details>}
   <label className="checkline inner"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>我确认价格对应所选规格、采购数量与销售单位</label>
   <Button className="inner" disabled={!selectedOffer||!data.title.trim()||!!purchaseError||!confirmed||loadingCatalog} onClick={apply}>采用所选规格并核价 <ArrowRight size={16}/></Button><p className="note">导入为新商品方案，清除上一款商品的重量、固定税额和账单覆盖；沿用当前经营费用预算，均待核验。原方案会保留在本机商品方案中。</p>
  </>}</div>}
  {p.sourceMethod&&<div className="imported-pricing" id="imported-pricing"><div className="panel-heading"><div><h2><CheckCircle2 size={18}/>当前导入商品 · {p.name}</h2><p className="note">采购单价 {money(p.purchase)} · 采购数量 {p.sourceQuantity} · SKU {p.sourceSku||'未提供'}</p></div>{p.sourceUrl&&<a className="outlink" href={p.sourceUrl} target="_blank" rel="noopener noreferrer">采购来源 ↗</a>}</div>
   <div className="fields source-required">{input('weight','包装后重量','kg')}{input('length','包装长','cm')}{input('width','包装宽','cm')}{input('height','包装高','cm')}{p.taxMode==='manual'&&input('importTax','每件进口税费','CNY')}{input('chinaTax','每件中国税费','CNY')}</div>
   {p.commissionStatus==='unresolved'&&<p className="note bad">类目尚未唯一确定。<button className="link-button" onClick={onCategory}>选择对应商品类型 →</button></p>}
   <p className="note">还需核对带电 / 带磁属性、实际物流合同、汇率和国内运费。下方费用区域可以调整全部成本；商品链接无法提供店铺佣金和你的实际出口税费。</p>
   {recommendation.missing.length?<div className="readiness-message" role="status"><strong>还差 {recommendation.missing.length} 项，暂不生成建议售价</strong><p>{recommendation.missing.join('；')}</p></div>:recommendation.cny!==null?<div className="import-price-result"><div><span>{recommendation.unverified.length?'条件参考标价 · 费用仍待核验':'按已核验输入反算标价'}</span><strong>{money(recommendation.cny)}</strong><b>{recommendation.rub!==null?money(recommendation.rub,'RUB'):'卢布标价跨档，需单独复核'}</b><small>目标利润率 {p.target}% · 卖家降价 {p.discount}% · 预计剩余 {money(recommendation.profit)}/销售单位</small></div><Button onClick={()=>onPrice(recommendation.cny!)}>应用参考标价</Button></div>:<p className="note bad">当前物流档位或费用条件无法得到可验证的标价，请检查下方计算提示。</p>}
   <p className="note">此结果是达到目标利润率所需的成本价格，不是已验证能成交的市场售价。当前内置佣金和RETS物流为历史模板，准确结算仍取决于现行费率与实际账单。</p>
  </div>}
 </section>;
}
