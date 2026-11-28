import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { openDatabase, ROOT } from '../apps/server/database.mjs';
import { Workspace } from '../apps/server/service.mjs';
import { assistDraft, saveAi, aiStatus } from '../apps/server/assistant.mjs';
import { toOzonItems } from '../packages/platforms/ozon.mjs';
import { pricingDefaults, pricingResult, targetPrice } from '../packages/core/pricing.mjs';
import { translateTexts, categoryCandidates } from '../apps/server/translation.mjs';

test('content-only AI keeps writing available without category lookup or assignment', async () => {
  const db = await openDatabase(mkdtempSync(path.join(ROOT, 'tmp', 'content-only-')));
  const w = new Workspace(db, {
    assistantFetch: async () => ({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                titleRu: 'Коробка',
                descriptionRu: 'Коробка для хранения.',
                titleZh: '收纳盒',
                descriptionZh: '用于收纳的盒子。',
                keywords: ['收纳'],
              }),
            },
          },
        ],
      }),
    }),
  });
  try {
    w.seedDemo();
    w.setSetting('aiConfig', { baseUrl: 'https://model.example/v1', model: 'fake' });
    const draft = w.drafts()[0];
    w.metadata = async () => {
      throw new Error('Content-only request must not fetch category metadata');
    };
    const result = await assistDraft(w, draft.id, { revision: draft.revision, contentOnly: true });
    assert.equal(result.title, 'Коробка');
    assert.equal(result.category, null);
    assert.equal(result.message.includes('类目'), false);
    assert.deepEqual(w.draft(draft.id), draft);
  } finally {
    db.close();
  }
});

test('translation caches by source and target, rejects partial responses and arbitrary destinations', async () => {
  const cache = new Map();
  let calls = 0;
  const workspace = {
    setting: (key) => cache.get(key),
    setSetting: (key, value) => cache.set(key, value),
    translationFetch: async (url, init) => {
      calls++;
      assert.equal(new URL(url).hostname, 'edge.microsoft.com');
      return {
        ok: true,
        json: async () =>
          JSON.parse(init.body).map((text) => ({ translations: [{ text: `translated ${text}` }] })),
      };
    },
  };
  const input = { from: 'zh-CHS', to: 'ru', texts: ['测试'] };
  await translateTexts(workspace, input);
  await translateTexts(workspace, input);
  assert.equal(calls, 1);
  await translateTexts(workspace, { ...input, to: 'en' });
  assert.equal(calls, 2);
  await assert.rejects(
    translateTexts(workspace, { ...input, to: 'https://other.example' }),
    /语言/,
  );
  workspace.translationFetch = async () => ({ ok: true, json: async () => [] });
  await assert.rejects(translateTexts(workspace, { ...input, texts: ['不完整'] }), /不完整/);
  assert.equal(
    categoryCandidates(
      [
        {
          description_category_id: 1,
          disabled: true,
          children: [{ type_id: 2, type_name: '收纳盒' }],
        },
      ],
      '收纳盒',
    ).category,
    null,
  );
  assert.equal(
    categoryCandidates(
      [
        {
          description_category_id: 1,
          children: [
            { type_id: 2, type_name: '收纳盒' },
            { type_id: 3, type_name: '收纳盒' },
          ],
        },
      ],
      '收纳盒',
    ).category,
    null,
  );
});
const p = {
  ...pricingDefaults,
  shipping: 29.76,
  commissionLow: 12,
  commissionMid: 14.5,
  commissionHigh: 14.5,
  importTax: 0,
  chinaTax: 0,
};
test('pricing matches colleague visible example and target, with tier/rounding minimum', () => {
  const result = pricingResult(199, 449, p);
  assert.equal(result.total, 388.66);
  assert.equal(result.profit, 60.34);
  assert.equal(targetPrice(199, p).priceCny, 462.68);
  assert.equal(targetPrice(199, p).price, 5089.48);
  assert.throws(() => targetPrice(150, pricingDefaults), /补齐/);
  assert.notEqual(targetPrice(150, p).price, targetPrice(96, p).price);
  for (const cost of [20, 75, 199]) {
    const x = targetPrice(cost, p);
    let first;
    for (let cent = 1; cent <= Math.round(x.priceCny * 100); cent++) {
      if (pricingResult(cost, cent / 100, p).margin + 1e-9 >= p.margin) {
        first = cent / 100;
        break;
      }
    }
    assert.equal(x.priceCny, first);
  }
});
test('deleting and restoring source preserves drafts and inventory overrides', async () => {
  mkdirSync(path.join(ROOT, 'tmp'), { recursive: true });
  const db = await openDatabase(mkdtempSync(path.join(ROOT, 'tmp', 'assistance-')));
  try {
    const w = new Workspace(db);
    w.seedDemo();
    const product = w.products()[0],
      draft = w.createDraft(product.id);
    assert.equal(draft.variants[0].stock, 999);
    draft.variants[0].stock = 23;
    const saved = w.saveDraft(draft.id, draft);
    w.deleteProduct(product.id, { updatedAt: product.updated_at });
    assert.equal(w.products().length, 0);
    assert.equal(w.draft(saved.id).variants[0].stock, 23);
    assert.throws(() => w.createDraft(product.id), /删除/);
    const deleted = w.products(true)[0];
    w.deleteProduct(product.id, { updatedAt: deleted.updated_at }, true);
    assert.equal(w.products().length, 1);
    assert.equal(w.draft(saved.id).revision, saved.revision);
  } finally {
    db.close();
  }
});
test('AI uses actual category candidates, encrypts key, and Chinese stays out of Ozon payload', async () => {
  const db = await openDatabase(mkdtempSync(path.join(ROOT, 'tmp', 'assistant-model-')));
  const calls = [];
  const w = new Workspace(db, {
    vault: async (action, value) => (action === 'protect' ? `encrypted:${value}` : value.slice(10)),
    assistantFetch: async (url, init) => {
      calls.push({ url, init });
      return {
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify(
                  calls.length === 1
                    ? {
                        titleRu: 'Коробка для хранения',
                        descriptionRu: 'Коробка для хранения вещей.',
                        titleZh: '收纳盒',
                        descriptionZh: '用于存放物品的收纳盒。',
                        keywords: ['收纳'],
                      }
                    : { categoryId: 100, typeId: 101 },
                ),
              },
            },
          ],
        }),
      };
    },
  });
  try {
    w.seedDemo();
    const draft = w.drafts()[0];
    await saveAi(w, { baseUrl: 'https://model.example/v1', model: 'test', key: 'fake-key' });
    assert.equal(aiStatus(w).hasKey, true);
    assert.equal(JSON.stringify(aiStatus(w)).includes('fake-key'), false);
    const result = await assistDraft(w, draft.id, {
      revision: draft.revision,
      storeId: draft.storeId,
    });
    const saved = w.saveDraft(draft.id, { ...draft, ...result });
    const payload = JSON.stringify(toOzonItems(saved));
    assert.equal(payload.includes('reviewTranslation'), false);
    assert.equal(payload.includes(result.reviewTranslation.description), false);
    assert.equal(saved.reviewTranslation.title, '收纳盒');
    assert.equal(calls[0].url, 'https://model.example/v1/chat/completions');
    await saveAi(w, { baseUrl: 'https://another.example/v1', model: 'other' });
    assert.equal(aiStatus(w).hasKey, false);
    await assert.rejects(assistDraft(w, draft.id, { revision: draft.revision }), /更新/);
  } finally {
    db.close();
  }
});
