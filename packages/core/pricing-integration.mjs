// Integration adapter for the user-provided local pricing workbench.
import {
  makeProduct,
  parseProduct,
  calculate,
  solvePrice,
  cnyToRubCeil,
  meetsTarget,
  validate,
} from '../pricing-workbench/lib/pricing.ts';

export const PRICING_ENGINE = 'local-2026-10-20';
export function changeDraftCurrency(draft, currency) {
  if (draft.currency === currency) return { draft, error: '' };
  const changed = { ...draft, currency, variants: draft.variants.map(v => ({...v, price: 0})) };
  try {
    if (draft.pricingConfig?.engine !== PRICING_ENGINE)
      throw new Error('没有已保存的定价参数，请设置定价器或填写新币种售价。');
    return { draft: applyDraftPricing(changed, previewDraftPricing(changed, productForDraft(changed))), error: '' };
  } catch (error) {
    return { draft: changed, error: `币种已改为 ${currency}，旧币种售价已清空。${error.message}` };
  }
}
function currencyOf(draft) {
  if (!['CNY', 'RUB'].includes(draft.currency))
    throw new Error('原定价器仅支持 CNY / RUB，请先核对店铺与草稿币种。');
  return draft.currency;
}
export function productForDraft(draft) {
  const currency = currencyOf(draft);
  const saved =
    draft.pricingConfig?.engine === PRICING_ENGINE
      ? parseProduct(draft.pricingConfig.product)
      : makeProduct();
  return {
    ...saved,
    // This workspace's purchase cost already includes tax. Keep explicit extra fees.
    importTax: saved.importTax ?? 0,
    chinaTax: saved.chinaTax ?? 0,
    id: `draft-${draft.id}`,
    name: draft.sourceTitle || draft.title || '草稿商品',
    purchase: draft.variants[0]?.cost ?? null,
    price: draft.variants[0]?.price || null,
    currency,
    weight: draft.weight > 0 ? draft.weight / 1000 : null,
    length: draft.depth > 0 ? draft.depth / 10 : null,
    width: draft.width > 0 ? draft.width / 10 : null,
    height: draft.height > 0 ? draft.height / 10 : null,
  };
}
function packagingForDraft(p) {
  const values = {
    weight: p.weight * 1000,
    depth: p.length * 10,
    width: p.width * 10,
    height: p.height * 10,
  };
  for (const [key, value] of Object.entries(values)) {
    if (!Number.isFinite(value) || value <= 0 || Math.abs(value - Math.round(value)) > 0.000001)
      throw new Error('包装请精确到整数 g 和 mm，以便与平台草稿一致。');
    values[key] = Math.round(value);
  }
  return values;
}
export function previewDraftPricing(draft, input) {
  const currency = currencyOf(draft);
  const p = parseProduct(input);
  if (!['catalog', 'manual'].includes(p.commissionStatus))
    throw new Error('请在定价器选择准确商品类型，或确认手动佣金费率。');
  if (Object.keys(p.feeOverrides).length)
    throw new Error('账单覆盖不能用于新售价反算，请先清除账单覆盖。');
  if (p.chinaTax === null || (p.taxMode === 'manual' && p.importTax === null))
    throw new Error('请补齐中国税费和进口税费，确认零费用时填写 0。');
  if (!Array.isArray(draft.variants) || !draft.variants.length || draft.variants.length > 100)
    throw new Error('草稿规格数量应为 1–100。');
  const skus = new Set();
  const cache = new Map();
  const rows = draft.variants.map((v) => {
    if (typeof v.sku !== 'string' || !v.sku.trim() || skus.has(v.sku.trim()))
      throw new Error('请补齐不重复的 SKU。');
    skus.add(v.sku.trim());
    if (typeof v.cost !== 'number' || !Number.isFinite(v.cost) || v.cost <= 0)
      throw new Error(`SKU ${v.sku} 缺少有效采购价。`);
    if (!cache.has(v.cost)) {
      const product = { ...p, purchase: v.cost };
      const errors = validate(product, true);
      if (errors.length) throw new Error(errors.join('；'));
      const cny = solvePrice(product, p.target);
      if (cny === null)
        throw new Error(`采购价 ${v.cost} CNY 未找到可验证的目标售价，请核对费用与物流限制。`);
      const price = currency === 'RUB' ? cnyToRubCeil(cny, p.fx) : cny;
      const result = calculate({ ...product, price, currency });
      if (
        !result.ok ||
        !result.taxesComplete ||
        !meetsTarget(result.profit, result.revenue, p.target)
      )
        throw new Error(
          `采购价 ${v.cost} CNY 换算后未达到目标利润率或跨越收费档位，请调整参数后重新计算。`,
        );
      cache.set(v.cost, {
        price,
        cny,
        profit: result.profit,
        margin: result.margin,
        freight: result.ship.cost,
        commission: result.commission,
        issues: result.issues,
      });
    }
    return { sku: v.sku, name: v.name, cost: v.cost, oldPrice: v.price ?? 0, ...cache.get(v.cost) };
  });
  return {
    fingerprint: JSON.stringify(draft),
    currency,
    rows,
    packaging: packagingForDraft(p),
    config: { engine: PRICING_ENGINE, product: p },
  };
}
export function applyDraftPricing(draft, preview) {
  if (preview.fingerprint !== JSON.stringify(draft))
    throw new Error('草稿内容已变化，请重新计算并预览。');
  return {
    ...draft,
    ...preview.packaging,
    pricingConfig: preview.config,
    variants: draft.variants.map((v, i) => ({ ...v, price: preview.rows[i].price })),
  };
}
