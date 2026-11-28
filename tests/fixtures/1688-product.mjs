// Selected public product fields observed on offer 798140092344 on 2026-10-16.
// No cookies, account state, private API responses or full page context retained.
export const title = '外贸热卖多款成人女士啤酒服套装啤酒节连衣裙巴代利亚舞台表演服';
const ids = [
  [5610133119466,5610133119467,5610133119468,5610133119469,5768162992271],
  [5450838132854,5450838132856,5450838132858,5450838132860,5768162992267],
  [5610133119461,5610133119462,5610133119463,5610133119464,5768162992272],
  [5450838132855,5450838132857,5450838132859,5450838132861,5768162992268],
  [5610133119451,5610133119452,5610133119453,5610133119454,5768162992270],
  [5610133119456,5610133119457,5610133119458,5610133119459,5768162992269],
  [5610133119486,5610133119487,5610133119488,5610133119489,5768162992266],
];
const sizes = ['S','M','L','XL','2XL'];
const stockOverrides = {5450838132860:99998,5450838132857:99998,5610133119451:99998,5768162992269:99997,5768162992266:99998,5610133119489:99998};
const colors = ids.map((_,i)=>`${8003+i}【上衣+裙子+围裙+丝带】`);
export const skuModel = {
  skuProps: [{ prop:'颜色', value:colors.map(name=>({name})) },{ prop:'尺码', value:sizes.map(name=>({name})) }],
  skuPriceScale: '96.00-150.00',
  skuInfoMap: Object.fromEntries(ids.flatMap((row,i)=>row.map((skuId,j)=>{
    const specAttrs=`${colors[i]}&gt;${sizes[j]}`;
    return [specAttrs,{skuId,specAttrs,price:i===6?'96.00':'150.00',canBookCount:stockOverrides[skuId]||99999}];
  }))),
};
export const gallery = {fields:{offerId:798140092344,subject:title,offerImgList:[
  'https://cbu01.alicdn.com/img/ibank/O1CN01Jy0o8Q1LOPdHACXwj_!!2216488441289-0-cib.jpg',
  'https://cbu01.alicdn.com/img/ibank/O1CN01mv5Yyi1LOPdGmjXOf_!!2216488441289-0-cib.jpg',
]}};
export const productPackInfo = {fields:{pieceWeightScale:{
  columnList:[{label:'长(cm)',name:'length'},{label:'宽(cm)',name:'width'},{label:'高(cm)',name:'height'},{label:'重量(g)',name:'weight'}],
  pieceWeightScaleInfo:[{length:40,width:30,height:5,weight:500}],
}}};
export function fixtureHtml(model=skuModel, pictures=gallery) {
  // Numeric object keys outside the selected JSON objects must not break parsing.
  const context = JSON.stringify({ gallery:pictures, skuModel:model, productPackInfo });
  return `<meta charset="utf-8"><title>${title} - 阿里巴巴</title><h1 itemprop="name">广州睿可服饰有限公司</h1>
  <div id="productTitle"><h1>${title}</h1></div>
  <div id="productAttributes"><table><tr><th class="ant-descriptions-item-label">面料名称</th><td class="ant-descriptions-item-content">涤纶</td><th class="ant-descriptions-item-label">品牌</th><td class="ant-descriptions-item-content">RKFZC</td></tr></table></div>
  <div id="description"><v-detail-s></v-detail-s></div>
  <script type="application/x-fixture">window.context=(function(){})(window.contextPath,${context.slice(0,-1)},"skuFeatures":{5768162992269:{}}});</script>`;
}
