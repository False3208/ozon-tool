import test from 'node:test';
import assert from 'node:assert/strict';
import * as pricing from '../packages/core/pricing.mjs';

const draft = () => ({
  id: 'draft-1',
  revision: 4,
  currency: 'RUB',
  storeId: 'store-1',
  title: '商品',
  categoryId: 123,
  attributes: [{ id: 1, values: [{ value: '保留' }] }],
  weight: 500,
  depth: 400,
  width: 300,
  height: 50,
  variants: [
    { sku: 'A-S', name: 'A 小', cost: 150, price: 800, stock: 999 },
    { sku: 'B-S', name: 'B 小', cost: 96, price: 600, stock: 123, barcode: '123' },
    {
      sku: 'A-M',
      name: 'A 中',
      cost: 150,
      price: 850,
      stock: 0,
      attributes: [{ id: 2, values: [] }],
    },
  ],
});
const results = () => [
  { cost: 96, price: 2199.99 },
  { cost: 150, price: 3299 },
];

test('external pricing results fill matching SKUs without changing other draft data', () => {
  assert.equal(
    typeof pricing.createPricePreview,
    'function',
    'pricing result preview is implemented',
  );
  const original = draft();
  const before = structuredClone(original);
  const preview = pricing.createPricePreview(original, results(), 'RUB');
  const updated = pricing.applyPricePreview(original, preview);
  assert.deepEqual(
    updated.variants.map((v) => v.price),
    [3299, 2199.99, 3299],
  );
  assert.deepEqual(updated, {
    ...before,
    variants: before.variants.map((v, i) => ({ ...v, price: [3299, 2199.99, 3299][i] })),
  });
  assert.deepEqual(original, before);
  assert.deepEqual(
    preview.rows.map((v) => v.oldPrice),
    [800, 600, 850],
  );
});

test('results reject incomplete, duplicate, unknown cost groups and invalid money', () => {
  assert.equal(typeof pricing.createPricePreview, 'function');
  for (const rows of [
    [],
    results().slice(1),
    [...results(), results()[0]],
    [...results(), { cost: 200, price: 99 }],
  ]) {
    assert.throws(() => pricing.createPricePreview(draft(), rows, 'RUB'), /采购价|结果/);
  }
  for (const price of [0, -1, NaN, Infinity, '', null, 1.234]) {
    assert.throws(
      () =>
        pricing.createPricePreview(
          draft(),
          [
            { cost: 96, price },
            { cost: 150, price: 100 },
          ],
          'RUB',
        ),
      /售价/,
    );
  }
});

test('currency mismatch never silently converts a calculator result', () => {
  assert.equal(typeof pricing.createPricePreview, 'function');
  assert.throws(() => pricing.createPricePreview(draft(), results(), 'CNY'), /币种/);
  for (const currency of ['CNY', 'USD', 'EUR']) {
    assert.equal(
      pricing.createPricePreview({ ...draft(), currency }, results(), currency).currency,
      currency,
    );
  }
});

test('changed revision, procurement cost, SKU, price or packaging invalidates a preview', () => {
  assert.equal(typeof pricing.createPricePreview, 'function');
  const preview = pricing.createPricePreview(draft(), results(), 'RUB');
  for (const mutate of [
    (d) => d.revision++,
    (d) => d.variants[0].cost++,
    (d) => d.variants.reverse(),
    (d) => d.variants[0].price++,
    (d) => d.weight++,
    (d) => (d.currency = 'CNY'),
  ]) {
    const changed = draft();
    mutate(changed);
    assert.throws(() => pricing.applyPricePreview(changed, preview), /变化|重新预览/);
  }
});

test('missing costs and ambiguous SKU identifiers cannot receive batch prices', () => {
  assert.equal(typeof pricing.createPricePreview, 'function');
  for (const mutate of [
    (d) => (d.variants[0].cost = 0),
    (d) => (d.variants[0].cost = null),
    (d) => (d.variants[0].sku = ''),
    (d) => (d.variants[0].sku = 'B-S'),
    (d) => (d.variants = []),
  ]) {
    const changed = draft();
    mutate(changed);
    assert.throws(() => pricing.createPricePreview(changed, results(), 'RUB'), /采购价|SKU|规格/);
  }
});
