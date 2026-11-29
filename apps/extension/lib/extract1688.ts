// Shared by manual capture and explicitly enabled agent tasks. Reads product DOM and embedded product JSON, never cookies/account storage.
// Keep this function self-contained: browser.scripting serializes its body.
export function extract1688() {
  if (/验证码|访问验证|安全验证|登录/.test(document.title) || location.pathname.includes('_____tmd_____'))
    throw new Error('当前页面是验证或登录页，请完成验证并打开商品详情后再采集。');
  let structured: any = null;
  // 1688's context contains non-JSON numeric keys elsewhere. Extract only known
  // product objects as JSON, without evaluating the page's JavaScript.
  function objectAfter(text: string, key: string): any {
    const match = new RegExp('"' + key + '"\\s*:\\s*\\{').exec(text);
    if (!match) return null;
    const start = match.index + match[0].lastIndexOf('{');
    let depth = 0, quoted = false, escaped = false;
    for (let i = start; i < Math.min(text.length, start + 2_000_000); i++) {
      const c = text[i];
      if (quoted) {
        if (escaped) escaped = false;
        else if (c === '\\') escaped = true;
        else if (c === '"') quoted = false;
      } else if (c === '"') quoted = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        try { return JSON.parse(text.slice(start, i + 1)); } catch { return null; }
      }
    }
    return null;
  }
  const sourceKey = location.pathname.match(/\/offer\/(\d+)\.html/)?.[1];
  let skuModel: any = null, gallery: any = null, pack: any = null;
  for (const script of document.scripts) {
    const text = script.src ? '' : script.textContent || '';
    if (!text.includes('})(window.contextPath,') || text.length > 2_000_000) continue;
    const candidate = objectAfter(text, 'gallery')?.fields;
    if (sourceKey && String(candidate?.offerId) !== sourceKey) continue;
    gallery = candidate;
    skuModel = objectAfter(text, 'skuModel');
    pack = objectAfter(text, 'productPackInfo')?.fields?.pieceWeightScale;
    break;
  }
  function findProduct(node: any): any {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) {
      for (const v of node) {
        const hit = findProduct(v);
        if (hit) return hit;
      }
      return null;
    }
    if ([node['@type']].flat().includes('Product')) return node;
    return findProduct(node['@graph']);
  }
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      structured = findProduct(JSON.parse(script.textContent || ''));
      if (structured) break;
    } catch {
      /* Invalid source data is skipped. */
    }
  }
  // The first itemprop=name/h1 can belong to the supplier, not the product.
  const pageTitle = document.title.replace(/\s*[-_|–—]\s*(阿里巴巴|1688).*$/, '').trim();
  const cleanTitle = (value: unknown) => {
    const text = String(value || '').replace(/\s+/g, ' ').trim();
    return /(?:有限公司|有限责任公司|旗舰店|专营店)$/.test(text) ||
      /^(?:阿里巴巴|1688|验证码拦截|访问验证|登录|请登录)$/.test(text) ? '' : text;
  };
  const title = cleanTitle(document.querySelector('#productTitle h1')?.textContent) ||
    cleanTitle(gallery?.subject) || cleanTitle(structured?.name) || cleanTitle(pageTitle) ||
    cleanTitle(document.querySelector('meta[property="og:title"]')?.getAttribute('content')) ||
    [...document.querySelectorAll('h1,.title-text')].map(el => cleanTitle(el.textContent)).find(Boolean) || '';
  const imageSet = new Set<string>();
  function addImage(value: any) {
    try {
      const u = new URL(typeof value === 'string' ? value : value?.url, location.href);
      if (u.protocol === 'https:') imageSet.add(u.href);
    } catch {}
  }
  for (const img of [structured?.image || []].flat()) addImage(img);
  for (const img of gallery?.offerImgList || gallery?.mainImage || []) addImage(img);
  const container =
    document.querySelector(
      '[class*="gallery"],[class*="Gallery"],[class*="main-image"],[class*="mainImage"]',
    );
  for (const img of container?.querySelectorAll('img') || []) {
    if (imageSet.size && gallery) break;
    if (img.naturalWidth >= 250 && img.naturalHeight >= 250) addImage(img.currentSrc || img.src);
  }
  const offerData = structured?.offers;
  let offers = Array.isArray(offerData) ? offerData : offerData?.offers;
  if (!offers && offerData?.['@type'] === 'Offer' && (offerData.sku || structured.sku)) {
    offers = [{ ...offerData, sku: offerData.sku || structured.sku, name: offerData.name || title }];
  }
  let variants: any[] =
    Array.isArray(offers) && offers.length
      ? offers.slice(0, 100).map((v: any, i: number) => ({
          sku: String(v.sku || `SKU-${i + 1}`),
          name: String(v.name || `规格 ${i + 1}（请核对）`),
          cost: Number(v.price) || 0,
          stock: 0,
        }))
      : [
          {
            sku: 'SKU-001',
            name: '待核对规格（未读取完整 SKU）',
            cost: Number(structured?.offers?.price || structured?.offers?.lowPrice) || 0,
            stock: 0,
          },
        ];
  if (skuModel?.skuInfoMap && typeof skuModel.skuInfoMap === 'object') {
    const entries = Object.entries(skuModel.skuInfoMap) as [string, any][];
    if (entries.length > 100) throw new Error(`商品包含 ${entries.length} 个规格，超过当前 100 个上限；未截断发送。`);
    if (entries.length) variants = entries.map(([key, v]) => {
      const parts = String(v.specAttrs || key).replace(/&gt;/g, '>').replace(/&amp;/g, '&').split('>');
      const image = skuModel.skuProps?.[0]?.value?.find((x: any) => x.name === parts[0])?.imageUrl;
      return {
        sku: String(v.skuId || v.specId || ''), name: parts.join(' / '),
        sourceAttributes: (skuModel.skuProps || []).map((prop: any, index: number) => ({
          name: String(prop.prop || prop.name || ''), value: String(parts[index] || ''),
        })).filter((a: any) => a.name && a.value),
        cost: Number(v.price) || 0, stock: 0,
        supplierStock: v.canBookCount != null && Number.isSafeInteger(Number(v.canBookCount)) && Number(v.canBookCount) >= 0 ? Number(v.canBookCount) : null,
        ...(typeof image === 'string' && image.startsWith('https://') ? { image } : {}),
      };
    });
  }
  if (Array.isArray(offers) && offers.length > 100) throw new Error('商品超过 100 个规格，未截断发送。');
  const sourceAttributes: { name: string; value: string }[] = [];
  for (const label of document.querySelectorAll('#productAttributes .ant-descriptions-item-label')) {
    const value = label.nextElementSibling;
    if (value?.matches('.ant-descriptions-item-content')) sourceAttributes.push({
      name: (label.textContent || '').trim(), value: (value.textContent || '').trim(),
    });
  }
  type Package = { length: number; width: number; height: number; weight: number; dimensionUnit: string; weightUnit: string };
  const packageKeys = ['length', 'width', 'height', 'weight'] as const;
  function unitFactor(label: string, weight: boolean): number {
    const unit = label.replace(/\s/g, '').toLowerCase().match(/[（(]([^()（）]+)[）)]/)?.[1];
    const units: Record<string, number> = weight ? {g: 1, '克': 1, kg: 1000, '千克': 1000, '公斤': 1000}
      : {mm: 1, '毫米': 1, cm: 10, '厘米': 10, m: 1000, '米': 1000};
    return units[unit || ''] || 0;
  }
  function packageFrom(row: any, labels: Record<string, string>): Package | null {
    const values = {length: 0, width: 0, height: 0, weight: 0};
    for (const key of packageKeys) {
      const raw = String(row[key] ?? '').trim();
      const factor = unitFactor(labels[key] || '', key === 'weight');
      if (!/^\d+(?:\.\d+)?$/.test(raw) || !factor || Number(raw) <= 0) return null;
      values[key] = Math.round(Number(raw) * factor * 1000) / 1000;
      if (!Number.isFinite(values[key])) return null;
    }
    return {length: values.length, width: values.width, height: values.height, weight: values.weight, dimensionUnit: 'mm', weightUnit: 'g'};
  }
  let packagingRows: { name: string; packaging: Package | null }[] = [];
  if (Array.isArray(pack?.pieceWeightScaleInfo) && pack.pieceWeightScaleInfo.length) {
    const labels = Object.fromEntries((pack.columnList || []).map((c: any) => [c.name, String(c.label || '')]));
    packagingRows = pack.pieceWeightScaleInfo.map((row: any) => ({
      name: (pack.columnList || []).filter((c: any) => !['length','width','height','weight','volume'].includes(c.name))
        .map((c: any) => String(row[c.name] ?? '')).filter(Boolean).join(' / '),
      packaging: packageFrom(row, labels),
    }));
  }
  // Packaging may load after the embedded JSON. Read supplier tables with explicit units.
  if (!packagingRows.length || packagingRows.every(row => !row.packaging)) {
    for (const table of document.querySelectorAll('table')) {
      if (table.closest('.offer-list-wapper,.sdmap-dynamic-offer-list')) continue;
      const container = table.closest('.ant-table') || table;
      const rows = [...container.querySelectorAll('tr')];
      const header = rows.find(row => row.querySelector('th')) || rows[0];
      const headers = [...header?.querySelectorAll('th,td') || []].map(cell => (cell.textContent || '').trim());
      const patterns = {length: /^(?:长|长度)\s*[（(]/, width: /^(?:宽|宽度)\s*[（(]/, height: /^(?:高|高度)\s*[（(]/, weight: /^(?:重量|毛重|单重)\s*[（(]/};
      const indexes = Object.fromEntries(packageKeys.map(key => [key, headers.findIndex(label => patterns[key].test(label))])) as Record<typeof packageKeys[number], number>;
      if (!packageKeys.every(key => indexes[key] >= 0)) continue;
      const labels = Object.fromEntries(packageKeys.map(key => [key, headers[indexes[key]] || '']));
      const nameIndexes = headers.map((label, i) => /颜色|规格|尺码|款式/.test(label) ? i : -1).filter(i => i >= 0);
      const parsed = rows.filter(row => row !== header && !row.querySelector('th'))
        .map(row => [...row.querySelectorAll('td')].map(cell => (cell.textContent || '').trim()))
        .filter(cells => cells.length === headers.length && cells.some(Boolean))
        .map(cells => ({name: nameIndexes.map(i => cells[i]).join(' / '), packaging: packageFrom(Object.fromEntries(packageKeys.map(key => [key, cells[indexes[key]]])), labels)}));
      if (parsed.length) { packagingRows = parsed; break; }
    }
  }
  const firstPackage = packagingRows[0]?.packaging;
  const packaging = firstPackage && packagingRows.every(row => row.packaging && packageKeys.every(key => row.packaging![key] === firstPackage[key])) ? firstPackage : null;
  const detailImages = new Set<string>();
  const descriptionRoot = document.querySelector('#description v-detail-s')?.shadowRoot;
  const detailRoot = descriptionRoot || document.querySelector('#description');
  const sizeCharts: string[][][] = [];
  for (const table of detailRoot?.querySelectorAll('table') || []) {
    if (table.closest('.offer-list-wapper,.sdmap-dynamic-offer-list')) continue;
    const rows = [...table.querySelectorAll('tr')].slice(0, 60).map(row =>
      [...row.querySelectorAll('th,td')].slice(0,20).map(cell => (cell.textContent || '').trim().slice(0,200)));
    if (rows.length > 1 && rows[0]?.some(cell => /尺码|尺寸|size|俄罗斯|俄码/i.test(cell))) sizeCharts.push(rows);
    if (sizeCharts.length >= 10) break;
  }
  for (const img of detailRoot?.querySelectorAll('img') || []) {
    if (img.closest('.offer-list-wapper,.sdmap-dynamic-offer-list')) continue;
    try {
      const raw = img.getAttribute('src') || img.getAttribute('data-src');
      if (!raw) continue;
      const url = new URL(raw, location.href);
      if (url.protocol === 'https:') detailImages.add(url.href);
    } catch {}
  }
  return {
    source: '1688',
    url: location.origin + location.pathname,
    sourceKey,
    title,
    description: String(structured?.description || sourceAttributes.map(a => `${a.name}：${a.value}`).join('\n')),
    images: [...imageSet].slice(0, 30),
    detailImages: [...detailImages].slice(0, 100),
    sourceAttributes, packaging, packagingRows, sizeCharts,
    variants,
    warnings: [
      ...(variants.some(v => /未读取/.test(v.name)) ? ['未读取到商品规格，当前为占位项，不能作为真实 SKU 发送。'] : []),
      ...(variants.some(v => v.cost <= 0) ? ['采购价缺失，显示的 0 不代表商品免费。'] : []),
      ...(skuModel?.skuInfoMap ? ['采购价取自逐 SKU 标价，不采用新人优惠或全商品最低价；最终成交价以采购时为准。'] : []),
      ...(packagingRows.length && !packaging ? ['各规格包装不同或数据不完整，已保留包装明细；不能自动套用同一包装，请核对。'] : []),
      ...(!packagingRows.length ? ['未读取到含单位的包装表，请展开包装信息并等待加载后重新采集。'] : []),
      '请核对全部 SKU、阶梯价、图片与包装信息；草稿计划库存默认 999，可自行修改。',
    ],
    captureVersion: '1688-dom/0.1.4',
  };
}
