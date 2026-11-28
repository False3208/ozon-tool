import {requireValue} from './errors.mjs';
export function summarizeSale(offers,data){
 requireValue(Array.isArray(data?.items),'平台商品状态格式异常，不能确认在售',502);
 return offers.map(sku=>{
  const found=data.items.filter(p=>p.offer_id===sku);
  if(found.length!==1)return {sku,state:found.length?'unknown':'missing',reasons:[found.length?'平台返回重复SKU，需核对':'平台尚未查到此SKU']};
  const p=found[0],s=p.statuses||{},v=p.visibility_details||{},reasons=[];
  const platformSaysSelling=/^(Продается|On sale|Selling)$/i.test(s.status_name||'');
  if(p.is_archived===true||p.is_autoarchived===true)reasons.push('商品已归档');
  if(v.has_stock===false)reasons.push('平台显示无库存');
  if(v.has_price===false||!(Number(p.price)>0))reasons.push('平台未确认有效售价');
  const rejected=s.moderate_status==='declined'||s.validation_status==='failed'||s.status_failed===true||p.errors?.length>0;
  if(rejected)reasons.push('商品或本次更新未通过平台检查');
  if(s.status_description)reasons.push(String(s.status_description));
  const state=rejected&&platformSaysSelling?'update_rejected':rejected||p.is_archived||p.is_autoarchived||v.has_stock===false||v.has_price===false?'blocked':
   platformSaysSelling&&s.moderate_status==='approved'&&s.validation_status==='success'&&v.has_stock===true&&v.has_price===true&&Number(p.price)>0?'selling':'unknown';
  if(state==='unknown')reasons.push('平台信息尚不足以确认可售，请稍后查询');
  return {sku,state,platformSaysSelling,statusName:s.status_name||'',moderation:s.moderate_status||'',validation:s.validation_status||'',price:p.price,currency:p.currency_code,reasons,errors:p.errors||[]};
 });
}
