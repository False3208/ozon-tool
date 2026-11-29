import { AppError } from '../core/errors.mjs';
import {ozonStyleLabel} from '../core/ozon-text.mjs';
export class OzonAdapter {
  constructor({ clientId, apiKey, transport = fetch }) {
    this.clientId = clientId;
    this.apiKey = apiKey;
    this.transport = transport;
  }
  async call(endpoint, body) {
    const response = await this.transport(`https://api-seller.ozon.ru${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Client-Id': this.clientId,
        'Api-Key': this.apiKey,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) {
      let message=`Ozon 请求失败（HTTP ${response.status}），请检查授权、接口版本和字段。`;
      if (response.status === 401) message = 'Ozon 拒绝凭据（HTTP 401），请核对同一店铺的 Client ID 与 Seller API Key。';
      if(response.status===403){
        message = 'Ozon 拒绝访问（HTTP 403），请在卖家后台核对密钥所属店铺和接口权限。';
        try{
          const body=await response.json();
          if(body.code===7 && /api access disabled/i.test(String(body.message)))
            message='Ozon 已将此店铺的 API 访问禁用，请在卖家后台联系 Ozon 支持恢复访问；重试发布或修改商品无法解决。';
        }catch{/* Non-JSON errors remain definite HTTP rejections. */}
      }
      const error = new AppError(
        message,
        502,
      );
      error.rejected = response.status >= 400 && response.status < 500 && response.status !== 408;
      throw error;
    }
    let data;
    try {
      data = await response.json();
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    } catch {
      throw new AppError('Ozon 返回了无法解析的响应', 502);
    }
    return data;
  }
  async categories() {
    try {
      return await this.call('/v1/description-category/tree', { language: 'ZH_HANS' });
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError('无法连接 Ozon Seller API，请检查本机到 api-seller.ozon.ru 的网络、代理和证书设置。', 502);
    }
  }
  attributes(categoryId, typeId) {
    return this.call('/v1/description-category/attribute', {
      description_category_id: Number(categoryId),
      type_id: Number(typeId),
      language: 'ZH_HANS',
    });
  }
  values(categoryId, typeId, attributeId, query = '', lastValueId = 0) {
    const body = {
      description_category_id: Number(categoryId),
      type_id: Number(typeId),
      attribute_id: Number(attributeId),
      language: 'ZH_HANS',
      limit: 100,
    };
    return this.call(
      query
        ? '/v1/description-category/attribute/values/search'
        : '/v1/description-category/attribute/values',
      query ? { ...body, value: query } : { ...body, last_value_id: Number(lastValueId) },
    );
  }
  async warehouses() {
    const result = [], seen = new Set();
    let cursor = '';
    for (let page = 0; page < 100; page++) {
      const data = await this.call('/v2/warehouse/list', { limit: 100, ...(cursor ? { cursor } : {}) });
      if (!Array.isArray(data.warehouses)) throw new AppError('Ozon 仓库列表格式异常，未获得完整仓库资料', 502);
      result.push(...data.warehouses);
      if (!data.has_next) return { result };
      if (typeof data.cursor !== 'string' || !data.cursor || seen.has(data.cursor))
        throw new AppError('Ozon 仓库分页异常，请稍后重试', 502);
      cursor = data.cursor;
      seen.add(cursor);
    }
    throw new AppError('Ozon 仓库分页超过限制，未获得完整仓库资料', 502);
  }
  publish(draft) {
    return this.call('/v3/product/import', { items: toOzonItems(draft) });
  }
  status(taskId) {
    const numericId = Number(taskId);
    if (!Number.isSafeInteger(numericId) || numericId <= 0)
      throw new AppError('平台任务编号不是可安全表示的正整数，请在卖家后台核对。');
    return this.call('/v1/product/import/info', { task_id: numericId });
  }
  products(offerIds) {
    return this.call('/v3/product/info/list', {offer_id:offerIds});
  }
  stocks(warehouseId, variants) {
    return this.call('/v2/products/stocks', {
      stocks: variants.map((v) => ({
        offer_id: v.sku,
        stock: Number(v.stock),
        warehouse_id: Number(warehouseId),
      })),
    });
  }
}

export function toOzonItems(draft) {
  const variantImages=new Set(draft.variants.map(v=>v.image).filter(Boolean));
  return draft.variants.map((v) => ({
    offer_id: v.sku,
    name: v.title?.trim() || draft.title,
    description_category_id: Number(draft.categoryId),
    type_id: Number(draft.typeId),
    price: Number(v.price).toFixed(2),
    currency_code: draft.currency,
    vat: draft.vat || '0',
    weight: Number(draft.weight),
    weight_unit: 'g',
    height: Number(draft.height),
    width: Number(draft.width),
    depth: Number(draft.depth),
    dimension_unit: 'mm',
    images: v.image ? [...new Set([v.image,...draft.images.filter(image=>!variantImages.has(image))])].slice(0,30) : draft.images,
    attributes: [
      ...new Map(
        [...(draft.attributes || []), ...(v.attributes || [])]
          .filter((x) => Number(x.id) !== 4191 && x.values?.length)
          .map((x) => [Number(x.id), Number(x.id)===10097 ? {...x,values:x.values.map(v=>({...v,value:ozonStyleLabel(v.value)}))} : x]),
      ).values(),
      { id: 4191, complex_id: 0, values: [{ value: draft.description }] },
    ],
    ...(v.barcode ? { barcode: v.barcode } : {}),
  }));
}
// Keep importing and storefront availability separate: success here is not "on sale".
export function importState(data) {
  const items = data.result?.items;
  if (!Array.isArray(items) || !items.length) return 'submitted';
  if (items.some((x) => x.status === 'failed' || x.errors?.length)) return 'failed';
  if (items.every((x) => x.status === 'imported')) return 'imported';
  return 'submitted';
}
