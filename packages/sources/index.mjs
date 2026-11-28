import { requireValue } from '../core/errors.mjs';
export const sources = {
  1688: { label: '1688', hosts: ['detail.1688.com'] },
  manual: { label: '手动导入', hosts: [] },
};
export function normalizeProduct(input) {
  const attributes = value => Array.isArray(value) ? value
    .filter(x => x && typeof x.name === 'string' && typeof x.value === 'string')
    .slice(0,100).map(x=>({name:x.name.slice(0,100),value:x.value.slice(0,2000)})) : [];
  const source = input.source || 'manual';
  requireValue(sources[source], '暂不支持该货源平台');
  requireValue(
    typeof input.title === 'string' && input.title.trim().length > 0,
    '商品标题不能为空',
  );
  let sourceKey = input.sourceKey;
  if (source === '1688') {
    let url;
    try {
      url = new URL(input.url);
    } catch {
      throw new Error('1688 商品链接无效');
    }
    requireValue(
      sources[source].hosts.includes(url.hostname) && /^\/offer\/\d+\.html/.test(url.pathname),
      '请使用 1688 商品详情链接',
    );
    sourceKey = url.pathname.match(/\d+/)[0];
  }
  requireValue(
    Array.isArray(input.variants) && input.variants.length > 0 && input.variants.length <= 100,
    '请输入 1–100 个规格',
  );
  requireValue(Array.isArray(input.images) && input.images.length <= 30, '图片不能超过 30 张');
  const images = input.images.filter(
    (x) =>
      typeof x === 'string' &&
      (/^https:\/\//i.test(x) || /^\/media\/[a-z0-9-]+\.(png|jpg|webp)$/.test(x)),
  );
  const normalizePackaging = packageInput => packageInput?.dimensionUnit === 'mm' && packageInput?.weightUnit === 'g' &&
    ['length', 'width', 'height', 'weight'].every(k => Number.isFinite(Number(packageInput[k])) && Number(packageInput[k]) > 0)
    ? { length: Number(packageInput.length), width: Number(packageInput.width), height: Number(packageInput.height),
        weight: Number(packageInput.weight), dimensionUnit: 'mm', weightUnit: 'g' } : null;
  return {
    source,
    sourceKey,
    title: input.title.trim().slice(0, 500),
    url: String(input.url || '').slice(0, 2000),
    images,
    detailImages: Array.isArray(input.detailImages) ? input.detailImages.filter(x => typeof x === 'string' && /^https:\/\//i.test(x)).slice(0, 100) : [],
    sourceAttributes: attributes(input.sourceAttributes),
    sizeCharts: Array.isArray(input.sizeCharts) ? input.sizeCharts.filter(Array.isArray).slice(0,10)
      .map(rows=>rows.filter(Array.isArray).slice(0,60).map(row=>row.slice(0,20).map(cell=>String(cell ?? '').slice(0,200)))) : [],
    packaging: normalizePackaging(input.packaging),
    packagingRows: Array.isArray(input.packagingRows) ? input.packagingRows.slice(0,100).map(row => ({
      name: String(row?.name || '').slice(0,200), packaging: normalizePackaging(row?.packaging),
    })) : [],
    variants: input.variants.map((v, i) => ({
      sku: String(v.sku || `SKU-${i + 1}`).slice(0, 100),
      name: String(v.name || '').slice(0, 200),
      sourceAttributes: attributes(v.sourceAttributes),
      cost: Math.max(0, Number(v.cost) || 0),
      stock: Math.max(0, Math.floor(Number(v.stock) || 0)),
      ...(v.supplierStock != null && Number.isSafeInteger(Number(v.supplierStock)) && Number(v.supplierStock) >= 0
        ? { supplierStock: Number(v.supplierStock) } : {}),
      ...(typeof v.image === 'string' && /^https:\/\//i.test(v.image) ? { image: v.image.slice(0, 2000) } : {}),
    })),
    description: String(input.description || '').slice(0, 10000),
    warnings: (input.warnings || []).filter((x) => typeof x === 'string').slice(0, 20),
    captureVersion: String(input.captureVersion || 'manual'),
    capturedAt: new Date().toISOString(),
  };
}
