// Diagnostics are read-only: never fill unknown values or claim full SKU capture.
export function sourceQuality(product){
 const p=product||{},variants=p.variants||[],issues=[];
 if(!p.images?.length)issues.push({field:'images',sku:'',message:'未采到商品主图'});
 if(!variants.length)issues.push({field:'variants',sku:'',message:'未采到规格'});
 if(!['length','width','height','weight'].every(k=>Number(p.packaging?.[k])>0))issues.push({field:'packaging',sku:'',message:p.packagingRows?.length?'包装明细不一致或不完整，不能共用第一行包装':'未采到完整包装尺寸和重量'});
 const seen=new Set();
 for(const v of variants){
  const sku=v.sku||'未命名规格';
  if(!v.sku||seen.has(v.sku))issues.push({field:'sku',sku,message:'SKU为空或重复'});seen.add(v.sku);
  if(!(Number(v.cost)>0))issues.push({field:'cost',sku,message:'缺少有效采购价'});
  if(!v.image)issues.push({field:'image',sku,message:'未采到此规格专属图片，请核对是否与主图共用'});
 }
 return {skuCount:variants.length,imageCount:p.images?.length||0,missingCosts:issues.filter(x=>x.field==='cost').length,missingVariantImages:issues.filter(x=>x.field==='image').length,issues,completenessConfirmed:false};
}
