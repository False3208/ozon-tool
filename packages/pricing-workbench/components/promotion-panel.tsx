"use client";
import {useMemo} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {calculate,convertMoney,money,type Product} from '@/lib/pricing';
export function PromotionPanel({product:p,onDiscount}:{product:Product;onDiscount:(n:number)=>void}){
 const r=useMemo(()=>calculate(p),[p]),base=useMemo(()=>Object.keys(p.feeOverrides).length?{ok:false as const,errors:['账单模式不外推活动']}:calculate({...p,discount:0}),[p]);
 const locked=Object.keys(p.feeOverrides).length>0;
 const rub=(n:number)=>money(convertMoney(n,p.fx,'RUB'),'RUB');
 return <section className="panel promotion-panel"><div className="panel-heading"><h2>最终售价 · 活动试算</h2><span className="tag amber">{r.ok&&!r.taxesComplete?'税费未齐':'按当前费用测算'}</span></div>
 <div className="dual-price-grid"><div className="price-tile"><span>上架标价</span><strong>{r.ok?money(r.listRub,'RUB'):'—'}</strong><small>{r.ok?money(r.list)+' CNY':'先补齐商品参数'}</small></div><div className="price-tile accent"><span>卖家活动价 · 降价 {p.discount}%</span><strong>{r.ok?money(r.sellerRub,'RUB'):'—'}</strong><small>{r.ok?money(r.seller)+' CNY':'输入有效售价后显示'}</small></div></div>
 <div className="discount-control"><label className="field"><span>卖家承担降价比例（10% = 九折）</span><div className="number-input"><Input type="number" aria-label="活动降价比例" min="0" max="99.99" step="0.1" value={p.discount} disabled={locked} onChange={e=>onDiscount(e.target.value===''?0:Number(e.target.value))}/><b>%</b></div></label><div className="button-row">{[0,5,10,15,20,30].map(d=><Button key={d} size="sm" variant={p.discount===d?'default':'outline'} disabled={locked} onClick={()=>onDiscount(d)}>{d===0?'不降价':`降 ${d}%`}</Button>)}</div></div>
 {locked&&<p className="note bad">当前含账单实扣，活动模拟已锁定。请先在成本明细中清除覆盖，恢复随售价变化的预算。</p>}
 {r.ok?<><div className="promotion-table-wrap"><table className="promotion-table"><thead><tr><th>单件结果</th><th>卖家不降价</th><th>当前活动</th></tr></thead><tbody><tr><td>卖家售价</td><td>{base.ok?<>{money(base.sellerRub,'RUB')}<small>{money(base.seller)} CNY</small></>:'—'}</td><td>{money(r.sellerRub,'RUB')}<small>{money(r.seller)} CNY</small></td></tr><tr><td>成本及准备金</td><td>{base.ok?money(base.total):'—'}</td><td>{money(r.total)}</td></tr><tr><td>单件经营剩余</td><td className={base.ok&&base.profit<0?'bad':'good'}>{base.ok?<>{money(base.profit)}<small>≈ {rub(base.profit)}</small></>:'—'}</td><td className={r.profit<0?'bad':'good'}><strong>{money(r.profit)}</strong><small>≈ {rub(r.profit)}</small></td></tr><tr><td>利润率</td><td>{base.ok?base.margin.toFixed(2)+'%':'—'}</td><td>{r.margin.toFixed(2)}%</td></tr></tbody></table></div><div className="promotion-foot"><span>买家商品实付：<b>{money(r.buyerRub,'RUB')}</b> / {money(r.buyer)} CNY</span>{base.ok&&<span>单件利润变化：<b className={r.profit-base.profit<0?'bad':'good'}>{money(r.profit-base.profit)} CNY</b></span>}</div>
 <p className="note">对比只改变卖家降价比例，平台优惠和补偿保持不变。费用按活动价重新分档核算；卢布为销售币种或按当前汇率换算，成本及利润以人民币逐项取整。买家另付税费不含在商品实付中。</p>{r.profit<0&&<p className="note bad" role="status">按当前活动设置，每卖一件预计亏损 {money(-r.profit)}。</p>}</>:<p className="note" role="status">{r.errors.join(' ')}</p>}</section>;
}
