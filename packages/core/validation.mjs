import { positive, publicImage } from './errors.mjs';
import {containsHan,ozonStyleLabel} from './ozon-text.mjs';
export function validateDraft(draft, store, attributes = []) {
  const issues = [];
  const add = (field, message, detail = {}) => issues.push({ field, message, ...detail });
  if (!store) add('storeId', '请选择目标店铺');
  if (!draft.title?.trim()) add('title', '请填写俄语标题');
  if (!draft.description?.trim()) add('description', '请填写商品描述');
  if (!positive(draft.categoryId) || !positive(draft.typeId))
    add('categoryId', '请选择有效的 Ozon 末级类目和商品类型');
  if (!Array.isArray(draft.images) || !draft.images.length) add('images', '至少添加一张商品图片');
  if (store?.mode === 'live' && draft.images?.some((x) => !publicImage(x)))
    add('images', '图片尚未全部上传到公开 HTTPS 存储，请检查图片自动上传连接和剩余空间后重试');
  for (const key of ['weight', 'width', 'height', 'depth'])
    if (!positive(draft[key])) add(key, '请补齐正数包装重量（g）与尺寸（mm）');
  if (!draft.variants?.length) add('variants', '至少保留一个规格');
  const seen = new Set();
  for (const [index, v] of (draft.variants ?? []).entries()) {
    if(store?.mode==='live') {
      const merged=new Map([...(draft.attributes||[]),...(v.attributes||[])].map(a=>[Number(a.id),a]));
      for(const [id,a] of merged) {
        if(id===4191)continue;
        if(a.values?.some(value=>!positive(value.dictionary_value_id)&&containsHan(id===10097?ozonStyleLabel(value.value):value.value)))
          add('attributes',`SKU ${v.sku} 的文字属性 ${id} 含中文，请改为俄语或明确款号后发布`,{attributeId:id,sku:v.sku});
      }
    }
    if (store?.mode==='live' && v.image && !publicImage(v.image)) add('images',`SKU ${v.sku} 的款式图片必须为公开 HTTPS 地址`);
    if (!v.sku?.trim() || seen.has(v.sku)) add('variants', `第 ${index + 1} 个 SKU 为空或重复`);
    seen.add(v.sku);
    if (!positive(v.price)) add('variants', `SKU ${v.sku || index + 1} 售价必须大于 0`);
    if (!Number.isInteger(Number(v.stock)) || Number(v.stock) < 0)
      add('variants', `SKU ${v.sku || index + 1} 库存必须为非负整数`);
  }
  if (draft.currency !== store?.currency) add('currency', '草稿币种必须与店铺币种一致');
  if (!draft.sourceReviewed) add('sourceReviewed', '请核对来源商品、规格完整性和图片使用权');
  for (const a of attributes.filter((a) => a.is_required)) {
    for (const variant of draft.variants || []) {
      const combined = [...(draft.attributes || []), ...(variant.attributes || [])];
      const values = combined.findLast((x) => Number(x.id) === Number(a.id))?.values;
      if (
        !values?.length ||
        values.every((v) => !String(v.value ?? '').trim() && !positive(v.dictionary_value_id))
      )
        add('attributes', `${variant.sku} 缺少必填属性：${a.name}（${a.id}）`, { attributeId: Number(a.id), sku: variant.sku });
      else if (a.dictionary_id && values.some((v) => !positive(v.dictionary_value_id)))
        add('attributes', `属性 ${a.name} 必须选择字典值`, { attributeId: Number(a.id), sku: variant.sku });
    }
  }
  return issues;
}

export function calculatePrice({
  cost = 0,
  shipping = 0,
  other = 0,
  rate = 0,
  margin = 0,
  exchange = 1,
}) {
  const totalRate = Number(rate) / 100 + Number(margin) / 100;
  if (
    totalRate >= 1 ||
    totalRate < 0 ||
    !positive(exchange) ||
    [cost, shipping, other].some((v) => !Number.isFinite(Number(v)) || Number(v) < 0)
  )
    return null;
  return (
    Math.ceil(
      (((Number(cost) + Number(shipping) + Number(other)) * Number(exchange)) / (1 - totalRate)) *
        100,
    ) / 100
  );
}
