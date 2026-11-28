import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeProduct,
  calculate,
  solvePrice,
  cnyToRubCeil,
} from '../packages/pricing-workbench/lib/pricing.ts';
import * as bridge from '../packages/core/pricing-integration.mjs';
const draft = () => ({
  id: 'draft-1',
  revision: 2,
  sourceTitle: '测试商品',
  currency: 'RUB',
  weight: 300,
  depth: 180,
  width: 120,
  height: 60,
  attributes: [{ id: 7, values: [] }],
  variants: [
    { sku: 'A', cost: 199, price: 10, stock: 5 },
    { sku: 'B', cost: 96, price: 20, stock: 0 },
    { sku: 'C', cost: 199, price: 30, stock: 15 },
  ],
});
const settings = () => ({
  ...makeProduct(true),
  commissionStatus: 'manual',
  importTax: 0,
  chinaTax: 0,
});
test('changing contract currency recomputes saved target prices instead of relabelling money', () => {
  const d = {...draft(), pricingConfig:{engine:bridge.PRICING_ENGINE,product:settings()}};
  const before = JSON.stringify(d);
  const result = bridge.changeDraftCurrency(d, 'CNY');
  assert.equal(result.draft.currency,'CNY');
  assert.equal(result.draft.variants[0].price,solvePrice({...settings(),purchase:199},settings().target));
  assert.equal(JSON.stringify(d),before);
  assert.equal(result.error,'');
  const missing = bridge.changeDraftCurrency(draft(),'CNY');
  assert.ok(missing.draft.variants.every(v=>v.price===0));
  assert.ok(missing.error);
  const unsupported = bridge.changeDraftCurrency(d,'USD');
  assert.ok(unsupported.error);
  assert.ok(unsupported.draft.variants.every(v=>v.price===0));
  assert.equal(bridge.changeDraftCurrency(d,'RUB').draft,d);
});
test('draft g/mm are converted to original kg/cm without guessing a product category', () => {
  const p = bridge.productForDraft(draft());
  assert.deepEqual([p.weight, p.length, p.width, p.height, p.purchase], [0.3, 18, 12, 6, 199]);
  assert.equal(p.commissionStatus, 'unresolved');
  assert.equal(p.chinaTax, 0);
  assert.equal(p.importTax, 0);
});

test('taxes included in purchase default to zero; old empty draft taxes adopt the default and explicit fees survive', () => {
  assert.equal(makeProduct().importTax, 0);
  assert.equal(makeProduct().chinaTax, 0);
  const d = {...draft(), currency:'CNY', pricingConfig:{engine:bridge.PRICING_ENGINE,product:{...settings(),importTax:null,chinaTax:null}}};
  const p = bridge.productForDraft(d);
  assert.equal(p.importTax,0);
  assert.equal(p.chinaTax,0);
  const result = bridge.applyDraftPricing(d,bridge.previewDraftPricing(d,p));
  assert.ok(result.variants.every(v=>v.price>0));
  assert.notEqual(result.variants[0].price,result.variants[1].price);
  d.pricingConfig.product.importTax=3;
  d.pricingConfig.product.chinaTax=2;
  assert.equal(bridge.productForDraft(d).importTax,3);
  assert.equal(bridge.productForDraft(d).chinaTax,2);
});
test('all SKU prices match the original calculator including RUB upward rounding and profit recheck', () => {
  const d = draft(),
    p = settings();
  const preview = bridge.previewDraftPricing(d, p);
  for (const [i, row] of preview.rows.entries()) {
    const original = { ...p, purchase: d.variants[i].cost };
    const expected = cnyToRubCeil(solvePrice(original, original.target), original.fx);
    assert.equal(row.price, expected);
    const result = calculate({ ...original, price: row.price, currency: 'RUB' });
    assert.ok(result.ok && result.margin >= p.target);
    assert.equal(row.profit, result.profit);
  }
  const applied = bridge.applyDraftPricing(d, preview);
  assert.deepEqual(applied.attributes, d.attributes);
  assert.deepEqual(
    applied.variants.map((v) => v.stock),
    [5, 0, 15],
  );
  assert.deepEqual(
    d.variants.map((v) => v.price),
    [10, 20, 30],
  );
  assert.equal(applied.pricingConfig.engine, 'local-2026-10-20');
  assert.equal(bridge.productForDraft(applied).commissionStatus, 'manual');
});
test('CNY targets preserve original native currency and custom volume weight calculation', () => {
  const d = { ...draft(), currency: 'CNY' };
  const p = {
    ...settings(),
    freightMode: 'custom',
    customBase: 10,
    customKg: 20,
    divisor: 6000,
    weightStep: 0.5,
    length: 41,
    width: 30,
    height: 20,
  };
  const quote = bridge.previewDraftPricing(d, p);
  assert.equal(quote.rows[0].price, solvePrice(p, p.target));
  assert.equal(quote.rows[0].freight, 100);
  assert.equal(bridge.applyDraftPricing(d, quote).depth, 410);
});
test('missing taxes, unresolved category, bill overrides, unsupported currency and missing SKU costs fail closed', () => {
  for (const patch of [
    { chinaTax: null },
    { importTax: null },
    { commissionStatus: 'unresolved' },
    { feeOverrides: { 广告: { amount: 0, currency: 'CNY' } } },
  ]) {
    assert.throws(
      () => bridge.previewDraftPricing(draft(), { ...settings(), ...patch }),
      /税|类型|账单/,
    );
  }
  assert.throws(
    () => bridge.previewDraftPricing({ ...draft(), currency: 'USD' }, settings()),
    /币种/,
  );
  const d = draft();
  d.variants[1].cost = 0;
  assert.throws(() => bridge.previewDraftPricing(d, settings()), /采购价/);
});
test('changes to a draft invalidate the preview and never apply stale prices', () => {
  const d = draft(),
    preview = bridge.previewDraftPricing(d, settings());
  d.revision++;
  assert.throws(() => bridge.applyDraftPricing(d, preview), /变化/);
});
