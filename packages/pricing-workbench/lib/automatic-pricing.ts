import { calculate, cnyToRubCeil, meetsTarget, solvePrice, type Product } from './pricing.ts';

// A manual sale price stays editable until another pricing input changes.
export function automaticPriceKey(product: Product): string {
  const { price, evidence, ...inputs } = product;
  return JSON.stringify(inputs);
}

export function targetListingPrice(
  product: Product,
  targetCny = solvePrice(product, product.target),
): number | null {
  if (targetCny === null) return null;
  const price = product.currency === 'CNY' ? targetCny : cnyToRubCeil(targetCny, product.fx);
  const result = calculate({ ...product, price });
  return result.ok && meetsTarget(result.profit, result.revenue, product.target) ? price : null;
}
