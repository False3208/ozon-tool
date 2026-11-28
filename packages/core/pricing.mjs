// Adapted from the visible cost breakdown of pricing-workbench.xian.chatgpt.site,
// inspected 2026-10-16. Freight is an explicit quote, not the site's unverified RETS table.
export const pricingDefaults = {
  exchange: 11,
  margin: 15,
  shipping: null,
  domestic: 5,
  packaging: 3,
  commissionLow: null,
  commissionMid: null,
  commissionHigh: null,
  logisticsRate: 2,
  logisticsMinRub: 15,
  logisticsMaxRub: 200,
  contractRate: 0.33,
  acquiringRate: 2,
  exchangeRate: 2,
  advertisingRate: 8,
  lossRate: 5,
  otherRate: 0,
  taxRate: 0,
  importTax: null,
  chinaTax: null,
  labor: 0,
  fixed: 0,
  other: 0,
};
const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
export function checkPricing(p) {
  for (const k of Object.keys(pricingDefaults)) {
    if (
      p[k] === null ||
      p[k] === '' ||
      p[k] === undefined ||
      !Number.isFinite(Number(p[k])) ||
      Number(p[k]) < 0
    )
      return '请补齐运费、类目佣金和税额等定价参数；确认不收费的项目填 0';
  }
  if (!(p.exchange > 0) || p.margin >= 100 || p.logisticsMaxRub < p.logisticsMinRub)
    return '汇率、目标利润率或物流费上下限不正确';
  if (
    Object.entries(p).some(
      ([k, v]) => (k.endsWith('Rate') || k.startsWith('commission')) && Number(v) > 100,
    )
  )
    return '比例费用不能超过 100%';
  return '';
}
export function pricingResult(cost, priceCny, input) {
  const p = input;
  const rub = round(priceCny * p.exchange);
  const commission =
    rub <= 1500 ? p.commissionLow : rub <= 5000 ? p.commissionMid : p.commissionHigh;
  const costs = [
    cost,
    p.domestic,
    p.packaging,
    p.shipping,
    (priceCny * commission) / 100,
    Math.min(p.logisticsMaxRub, Math.max(p.logisticsMinRub, (rub * p.logisticsRate) / 100)) /
      p.exchange,
    ...[
      'contractRate',
      'acquiringRate',
      'exchangeRate',
      'advertisingRate',
      'lossRate',
      'otherRate',
      'taxRate',
    ].map((k) => (priceCny * p[k]) / 100),
    p.importTax,
    p.chinaTax,
    p.labor + p.fixed,
    p.other,
  ].map(round);
  const total = round(costs.reduce((a, b) => a + b, 0));
  const profit = round(priceCny - total);
  return {
    priceCny,
    priceRub: rub,
    total,
    profit,
    margin: priceCny > 0 ? (profit / priceCny) * 100 : 0,
  };
}
export function targetPrice(cost, p, currency = 'RUB') {
  const error = checkPricing(p);
  if (error) throw new Error(error);
  if (!['RUB', 'CNY'].includes(currency)) throw new Error('该定价规则目前支持 RUB / CNY');
  if (!Number.isFinite(Number(cost)) || Number(cost) <= 0)
    throw new Error('请补齐各规格的正数采购价');
  p = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Number(v)]));
  const fixed =
    Number(cost) +
    p.domestic +
    p.packaging +
    p.shipping +
    p.importTax +
    p.chinaTax +
    p.labor +
    p.fixed +
    p.other;
  const rate = [
    'contractRate',
    'acquiringRate',
    'exchangeRate',
    'advertisingRate',
    'lossRate',
    'otherRate',
    'taxRate',
  ].reduce((n, k) => n + p[k], 0);
  // Find a conservative lower bound separately in each commission band, then
  // search cents in ascending order. Rounding can make profit non-monotonic.
  for (const [low, high, commission] of [
    [0, 1500, p.commissionLow],
    [1500, 5000, p.commissionMid],
    [5000, Infinity, p.commissionHigh],
  ]) {
    const slope = 1 - (rate + commission + p.margin) / 100;
    if (slope <= 0) continue;
    let lo = Math.max(0, (low - 0.005) / p.exchange),
      hi = Math.min(100000, (high + 0.005) / p.exchange);
    const upper = hi;
    const bound = (x) =>
      x * slope -
      fixed -
      Math.min(
        p.logisticsMaxRub,
        Math.max(p.logisticsMinRub, (x * p.exchange * p.logisticsRate) / 100),
      ) /
        p.exchange +
      0.12 +
      (0.005 * p.logisticsRate) / 100 / p.exchange;
    if (bound(hi) < 0) continue;
    for (let i = 0; i < 50; i++) {
      const mid = (lo + hi) / 2;
      if (bound(mid) >= 0) hi = mid;
      else lo = mid;
    }
    for (
      let cent = Math.max(1, Math.floor(lo * 100));
      cent <= Math.min(10000000, Math.ceil(upper * 100));
      cent++
    ) {
      const result = pricingResult(Number(cost), cent / 100, p);
      if (result.margin + 1e-9 >= Number(p.margin))
        return { ...result, price: currency === 'RUB' ? result.priceRub : result.priceCny };
    }
  }
  throw new Error('10 万元范围内无法达到目标利润率，请降低费用或利润目标');
}
// Transfer explicitly entered results from the external calculator. This does
// not use the historical estimation formulas below or infer any exchange rate.
export function createPricePreview(draft, results, currency) {
  if (!['RUB', 'CNY', 'USD', 'EUR'].includes(currency) || currency !== draft.currency)
    throw new Error('定价结果币种必须与草稿币种一致，请在原定价器中取得对应币种的售价。');
  if (!draft.variants?.length) throw new Error('草稿没有可定价的规格。');
  const skus = new Set();
  const costs = new Set();
  for (const v of draft.variants) {
    if (typeof v.cost !== 'number' || !Number.isFinite(v.cost) || v.cost <= 0)
      throw new Error('请先补齐每个规格的有效采购价。');
    if (typeof v.sku !== 'string' || !v.sku.trim() || skus.has(v.sku.trim()))
      throw new Error('请先补齐不重复的 SKU。');
    skus.add(v.sku.trim());
    costs.add(v.cost);
  }
  const prices = new Map();
  if (!Array.isArray(results)) throw new Error('定价结果格式不正确。');
  for (const row of results) {
    if (!row || !costs.has(row.cost) || prices.has(row.cost))
      throw new Error('定价结果包含重复或不属于本草稿的采购价。');
    if (
      typeof row.price !== 'number' ||
      !Number.isFinite(row.price) ||
      row.price <= 0 ||
      !Number.isSafeInteger(Math.round(row.price * 100)) ||
      Math.abs(row.price * 100 - Math.round(row.price * 100)) > 0.000001
    )
      throw new Error('售价须为大于 0、最多两位小数的有效金额。');
    prices.set(row.cost, row.price);
  }
  if (prices.size !== costs.size) throw new Error('请填写所有采购价对应的定价结果。');
  return {
    fingerprint: JSON.stringify(draft),
    currency,
    rows: draft.variants.map((v) => ({
      sku: v.sku,
      name: v.name,
      cost: v.cost,
      oldPrice: v.price ?? 0,
      price: prices.get(v.cost),
    })),
  };
}

export function applyPricePreview(draft, preview) {
  if (preview.fingerprint !== JSON.stringify(draft))
    throw new Error('草稿内容已变化，请重新预览售价。');
  return {
    ...draft,
    variants: draft.variants.map((v, i) => ({ ...v, price: preview.rows[i].price })),
  };
}
