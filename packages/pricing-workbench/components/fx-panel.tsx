"use client";
import {useEffect,useRef,useState} from 'react';
import {RefreshCw} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import type {Product} from '@/lib/pricing';
import type {FxQuote} from '@/lib/fx';
export function FxPanel({product:p,onChange}:{product:Product;onChange:(v:Partial<Product>)=>void}){
 const [quote,setQuote]=useState<FxQuote|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[serial,setSerial]=useState(0);
 const update=useRef(onChange);update.current=onChange;
 useEffect(()=>{
  let stopped=false,working=false;const controller=new AbortController();
  async function refresh(){if(working||document.visibilityState==='hidden')return;working=true;setBusy(true);
   try{const r=await fetch('/api/fx',{signal:controller.signal,cache:'no-store'});const data=await r.json() as {ok:boolean;message?:string;quote:FxQuote};if(!r.ok||!data.ok)throw Error(data.message||'汇率读取失败');if(stopped)return;
    const q=data.quote as FxQuote;setQuote(q);setError(q.stale?'来源日期超过7天，未自动应用。':q.future?'该参考价尚未生效，未自动应用。':'');
    if(p.fxMode==='cbr-auto'&&!q.stale&&!q.future)update.current({fx:q.fx,euroCny:q.euroCny,fxSource:q.source,fxDate:q.effectiveDate,fxUpdatedAt:q.fetchedAt});
   }catch(e){if(!stopped)setError((e as Error).message+' 当前计算汇率未更新。');}finally{working=false;if(!stopped)setBusy(false);}
  }
  void refresh();const interval=setInterval(refresh,15*60*1000);document.addEventListener('visibilitychange',refresh);
  return()=>{stopped=true;controller.abort();clearInterval(interval);document.removeEventListener('visibilitychange',refresh);};
 },[p.id,p.fxMode,serial]);
 const manual=(key:'fx'|'euroCny',value:string)=>onChange({[key]:value===''?0:Number(value),fxMode:'manual',fxSource:'手动输入 / 实际结算',fxDate:'',fxUpdatedAt:new Date().toISOString()});
 return <section className="panel compact exchange"><div className="panel-heading"><h2>换算与汇率</h2><button className="link-button" disabled={busy} onClick={()=>setSerial(v=>v+1)}><RefreshCw size={14} className={busy?'spin':''}/>刷新</button></div>
 <label className="field"><span>计算汇率模式</span><select className="native-select" value={p.fxMode} onChange={e=>onChange({fxMode:e.target.value as Product['fxMode']})}><option value="manual">手动结算汇率</option><option value="cbr-auto">自动采用央行每日参考价</option></select></label>
 <label className="field"><span>1 CNY = 多少 RUB</span><Input aria-label="1 CNY 对应卢布" type="number" min="0.000001" step="any" value={p.fx||''} onChange={e=>manual('fx',e.target.value)}/></label>
 <label className="field"><span>1 EUR = 多少 CNY</span><Input aria-label="1 EUR 对应人民币" type="number" min="0.000001" step="any" value={p.euroCny||''} onChange={e=>manual('euroCny',e.target.value)}/></label>
 <p className="note">计算来源：{p.fxSource}{p.fxDate&&` · 生效 ${p.fxDate}`}<br/>{p.fxUpdatedAt?`采用时间：${new Date(p.fxUpdatedAt).toLocaleString('zh-CN')}`:'尚未联网采用新汇率'}</p>
 {error&&<p className="note bad" role="status">{error}</p>}
 {quote&&<div className="fx-reference"><b>央行参考：1 CNY = {quote.fx} RUB</b><small>生效日 {quote.effectiveDate} · 查询 {new Date(quote.fetchedAt).toLocaleString('zh-CN')}</small>{p.fxMode==='manual'&&<Button size="sm" variant="outline" disabled={quote.stale||quote.future} onClick={()=>onChange({fx:quote.fx,euroCny:quote.euroCny,fxSource:quote.source,fxDate:quote.effectiveDate,fxUpdatedAt:quote.fetchedAt})}>采用这次参考价</Button>}</div>}
 <details className="tradingview-section" open><summary>TradingView 汇率行情</summary><a className="outlink" href="https://www.tradingview.com/symbols/CNYRUB/" target="_blank" rel="noopener noreferrer">打开 TradingView 查看报价</a><p className="note">行情按 TradingView 支持情况更新，休市、延迟及可用性以组件为准。组件无数值读取 API，不直接写入计算汇率。</p></details>
 <p className="note">央行数据每15分钟查询一次，属于每日参考价，不是实时成交价。实际结算请改用收款机构报价；自动更新只影响当前方案，不改动已登记快照。</p></section>;
}

