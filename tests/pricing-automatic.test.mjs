import test from 'node:test';
import assert from 'node:assert/strict';
import { makeProduct, calculate, meetsTarget } from '../packages/pricing-workbench/lib/pricing.ts';
import {
  automaticPriceKey,
  targetListingPrice,
} from '../packages/pricing-workbench/lib/automatic-pricing.ts';

test('automatic target pricing validates the result in the selected currency', () => {
  for (const currency of ['CNY', 'RUB']) {
    const p = {
      ...makeProduct(true),
      currency,
      commissionStatus: 'manual',
      importTax: 0,
      chinaTax: 0,
    };
    const price = targetListingPrice(p);
    assert.ok(price > 0);
    const result = calculate({ ...p, price });
    assert.ok(result.ok && meetsTarget(result.profit, result.revenue, p.target));
    assert.ok(targetListingPrice({ ...p, target: 25 }) > price);
    assert.equal(targetListingPrice({ ...p, purchase: null }), null);
    assert.equal(targetListingPrice({ ...p, commissionStatus: 'unresolved' }), null);
  }
});

test('manual price and evidence changes do not retrigger automatic pricing; calculation inputs do', () => {
  const p = makeProduct(true);
  const key = automaticPriceKey(p);
  assert.equal(automaticPriceKey({ ...p, price: 999 }), key);
  assert.equal(automaticPriceKey({ ...p, evidence: {} }), key);
  for (const change of [
    { target: 25 },
    { purchase: 250 },
    { fx: 12 },
    { weight: 1 },
    { currency: 'RUB' },
    { commissionHigh: 30 },
  ])
    assert.notEqual(automaticPriceKey({ ...p, ...change }), key);
});
