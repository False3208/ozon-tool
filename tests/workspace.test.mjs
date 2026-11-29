import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase, ROOT, createBackup, migrations } from '../apps/server/database.mjs';
import { Workspace } from '../apps/server/service.mjs';
import { createApp } from '../apps/server/main.mjs';
import { importState, toOzonItems, OzonAdapter } from '../packages/platforms/ozon.mjs';
import { calculatePrice, validateDraft } from '../packages/core/validation.mjs';
import { vault } from '../apps/server/vault.mjs';
import http from 'node:http';
import { restoreBackup } from '../scripts/restore.mjs';
import { acquireLock } from '../apps/server/lock.mjs';
import { stocksAcknowledged } from '../packages/core/reconciliation.mjs';
import { normalizeProduct } from '../packages/sources/index.mjs';

test('collected supplier metadata survives normalization without becoming listing inventory', async () => {
  const f = await fixture();
  try {
    const input = { source:'1688', url:'https://detail.1688.com/offer/798140092344.html', title:'真实规格参考', images:[],
      variants:[{sku:'5768162992269',name:'8008 / 2XL',cost:150,stock:0,supplierStock:99997,image:'https://example.com/sku.jpg',sourceAttributes:[{name:'尺码',value:'2XL'}]}],
      sizeCharts:[[['尺码','俄罗斯尺码'],['2XL','50']]],
      detailImages:['https://example.com/detail.jpg','javascript:bad'], sourceAttributes:[{name:'面料',value:'涤纶'}],
      packaging:{length:400,width:300,height:50,weight:500,dimensionUnit:'mm',weightUnit:'g'} };
    const result = f.workspace.collect(input);
    const saved = f.workspace.products().find(p=>p.id===result.id);
    assert.equal(saved.variants[0].supplierStock,99997);
    assert.equal(saved.variants[0].stock,0);
    assert.deepEqual(saved.detailImages,['https://example.com/detail.jpg']);
    assert.deepEqual(saved.sourceAttributes,input.sourceAttributes);
    assert.deepEqual(saved.variants[0].sourceAttributes,input.variants[0].sourceAttributes);
    assert.deepEqual(saved.sizeCharts,input.sizeCharts);
    const draft = f.workspace.createDraft(result.id);
    assert.deepEqual([draft.depth,draft.width,draft.height,draft.weight],[400,300,50,500]);
    assert.equal(draft.sourceReviewed,false);
    assert.equal(draft.variants[0].stock,999);
    assert.equal(normalizeProduct({...input,packaging:{...input.packaging,dimensionUnit:'cm'}}).packaging,null);
  } finally { f.db.close(); }
});

test('connection checks preserve concurrent store edits and never certify a replacement key', async () => {
  for (const replaceKey of [false, true]) {
    let finish;
    const response = new Promise(resolve => { finish = resolve; });
    const f = await fixture({ adapterFactory: () => ({ categories: () => response }) });
    try {
      const store = f.workspace.stores()[0];
      f.db.prepare('UPDATE stores SET body=? WHERE id=?').run(JSON.stringify({ ...store, mode: 'live' }), store.id);
      const pending = f.workspace.metadata(store.id, 'categories');
      f.db.prepare('UPDATE stores SET body=?,secret=? WHERE id=?').run(
        JSON.stringify({ ...store, mode: 'live', name: 'Edited during request', verifiedAt: null }), replaceKey ? 'replacement-ciphertext' : null, store.id);
      finish({ result: [] });
      await pending;
      assert.equal(f.workspace.store(store.id).name, 'Edited during request');
      assert.equal(!!f.workspace.store(store.id).verifiedAt, !replaceKey);
    } finally { f.db.close(); }
  }
});

test('stock acknowledgements must match each unique SKU and the requested warehouse', () => {
  const variants = [{ sku: 'A' }, { sku: 'B' }];
  const ok = [
    { offer_id: 'B', updated: true, warehouse_id: 1 },
    { offer_id: 'A', updated: true },
  ];
  assert.equal(stocksAcknowledged(ok, variants, 1), true);
  for (const rows of [
    [ok[0], ok[0]],
    [ok[0], { offer_id: 'C', updated: true }],
    [ok[0], { ...ok[1], warehouse_id: 2 }],
    [ok[0], null],
  ]) {
    assert.equal(stocksAcknowledged(rows, variants, 1), false);
  }
});

test('manual product reconciliation requires evidence, confirmation and current state; never dispatches', async () => {
  const f = await fixture({
    adapterFactory: () => {
      throw new Error('must not dispatch');
    },
  });
  try {
    const queued = await f.workspace.enqueue(f.draft.id, {
      revision: f.draft.revision,
      confirmed: true,
    });
    f.workspace.updateJob(queued.id, 'uncertain', { message: 'timeout' });
    const job = f.workspace.jobs()[0];
    const input = {
      target: 'product',
      outcome: 'not_received',
      note: '逐项核对全部 SKU，平台没有收到本次请求。',
      expectedUpdatedAt: job.updated_at,
      confirmed: true,
    };
    assert.throws(() => f.workspace.reconcile(job.id, { ...input, confirmed: false }), /确认/);
    assert.throws(() => f.workspace.reconcile(job.id, { ...input, note: '' }), /依据/);
    assert.throws(
      () => f.workspace.reconcile(job.id, { ...input, expectedUpdatedAt: 'old' }),
      /已更新/,
    );
    const result = f.workspace.reconcile(job.id, input);
    assert.equal(result.status, 'closed');
    assert.equal(result.result.message, 'timeout');
    assert.equal(result.result.reconciliations.length, 1);
    assert.throws(
      () =>
        f.workspace.reconcile(job.id, {
          ...input,
          expectedUpdatedAt: f.workspace.jobs()[0].updated_at,
        }),
      /不需要/,
    );
    await f.workspace.tick();
    const draft = f.workspace.saveDraft(f.draft.id, f.draft);
    const next = await f.workspace.enqueue(draft.id, { revision: draft.revision, confirmed: true });
    assert.notEqual(next.id, job.id);
  } finally {
    f.db.close();
  }
});

test('inventory reconciliation preserves original receipts and retry history', async () => {
  const f = await fixture();
  try {
    const queued = await f.workspace.enqueue(f.draft.id, {
      revision: f.draft.revision,
      confirmed: true,
    });
    await f.workspace.tick();
    f.workspace.updateJob(queued.id, 'simulated', {
      inventory: { status: 'needs_review', warehouseId: 1, response: { result: [] } },
    });
    const job = f.workspace.jobs()[0];
    f.workspace.reconcile(job.id, {
      target: 'inventory',
      outcome: 'not_applied',
      confirmed: true,
      expectedUpdatedAt: job.updated_at,
      note: '已检查全部规格库存及记录，确认本次操作完全未生效。',
    });
    assert.deepEqual(f.workspace.jobs()[0].result.inventory.response, { result: [] });
    await f.workspace.setStocks(job.id, { warehouseId: 1, confirmed: true });
    const result = f.workspace.jobs()[0].result;
    assert.equal(result.inventory.status, 'simulated');
    assert.equal(result.inventoryHistory[0].status, 'failed');
    assert.equal(result.reconciliations[0].previousStatus, 'needs_review');
  } finally {
    f.db.close();
  }
});

test('non-JSON 4xx rejection is definite; timeout and invalid success remain uncertain', async () => {
  for (const [status, rejected] of [
    [401, true],
    [408, false],
    [503, false],
    [200, undefined],
  ]) {
    const adapter = new OzonAdapter({
      clientId: '1',
      apiKey: 'fake',
      transport: async () => ({
        status,
        ok: status === 200,
        json: async () => {
          throw new Error('html');
        },
      }),
    });
    await assert.rejects(adapter.publish({ variants: [] }), (e) => e.rejected === rejected);
  }
});

test('inventory requires completed import, explicit confirmation and a store-owned warehouse', async () => {
  const f = await fixture();
  try {
    const job = await f.workspace.enqueue(f.draft.id, {
      revision: f.draft.revision,
      confirmed: true,
    });
    await assert.rejects(
      f.workspace.setStocks(job.id, { confirmed: true, warehouseId: 1 }),
      /导入完成/,
    );
    await f.workspace.tick();
    await assert.rejects(f.workspace.setStocks(job.id, { warehouseId: 1 }), /请确认/);
    await assert.rejects(
      f.workspace.setStocks(job.id, { confirmed: true, warehouseId: 999 }),
      /不属于/,
    );
    const results = await Promise.allSettled([
      f.workspace.setStocks(job.id, { confirmed: true, warehouseId: 1 }),
      f.workspace.setStocks(job.id, { confirmed: true, warehouseId: 1 }),
    ]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(f.workspace.jobs()[0].result.inventory.status, 'simulated');
  } finally {
    f.db.close();
  }
});
test('partial stock acknowledgement is not success and interrupted stocks are not auto-retried', async () => {
  let calls = 0;
  const f = await fixture({
    adapterFactory: () => ({
      warehouses: async () => ({ result: [{ warehouse_id: 1, name: 'Test warehouse' }] }),
      stocks: async () => {
        calls++;
        return { result: [{ offer_id: 'one', updated: true }] };
      },
    }),
  });
  try {
    const job = await f.workspace.enqueue(f.draft.id, {
      revision: f.draft.revision,
      confirmed: true,
    });
    const s = f.workspace.stores()[0];
    f.db
      .prepare('UPDATE stores SET body=? WHERE id=?')
      .run(JSON.stringify({ ...s, mode: 'live' }), s.id);
    f.db.prepare("UPDATE jobs SET mode='live',status='imported' WHERE id=?").run(job.id);
    const result = await f.workspace.setStocks(job.id, { confirmed: true, warehouseId: 1 });
    assert.equal(result.status, 'needs_review');
    await assert.rejects(
      f.workspace.setStocks(job.id, { confirmed: true, warehouseId: 1 }),
      /已有库存提交记录/,
    );
    assert.equal(calls, 1);
    f.db
      .prepare('UPDATE jobs SET result=? WHERE id=?')
      .run(JSON.stringify({ inventory: { status: 'submitting' } }), job.id);
    const recovered = new Workspace(f.db);
    assert.equal(recovered.jobs()[0].result.inventory.status, 'uncertain');
  } finally {
    f.db.close();
  }
});
test('stock adapter sends absolute quantities to the selected warehouse', async () => {
  let captured;
  const adapter = new OzonAdapter({
    clientId: '1',
    apiKey: 'test-only',
    transport: async (url, options) => {
      captured = { url, body: JSON.parse(options.body) };
      return { ok: true, json: async () => ({ result: [] }) };
    },
  });
  await adapter.stocks(123, [
    { sku: 'A', stock: 0 },
    { sku: 'B', stock: 20 },
  ]);
  assert.equal(captured.url, 'https://api-seller.ozon.ru/v2/products/stocks');
  assert.deepEqual(captured.body, {
    stocks: [
      { offer_id: 'A', stock: 0, warehouse_id: 123 },
      { offer_id: 'B', stock: 20, warehouse_id: 123 },
    ],
  });
});

test('only one worker can acquire a data directory and release allows restart', () => {
  const root = mkdtempSync(path.join(ROOT, 'tmp', 'lock-'));
  const release = acquireLock(root);
  assert.throws(() => acquireLock(root), /已有工作台/);
  release();
  acquireLock(root)();
});
test('backup restore recovers previous records and first backs up current data', async () => {
  const f = await fixture();
  let backupDir;
  try {
    backupDir = (await createBackup(f.db, f.root)).path;
    f.workspace.collect({
      source: 'manual',
      title: 'After backup',
      images: [],
      variants: [{ sku: 'a', cost: 1 }],
    });
    assert.equal(f.workspace.products().length, 2);
  } finally {
    f.db.close();
  }
  const result = await restoreBackup(backupDir, f.root);
  assert.ok(result.safetyBackup);
  const db = await openDatabase(f.root);
  try {
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM products').get().n, 1);
  } finally {
    db.close();
  }
});
test('pending same-store SKUs cannot be submitted from a second draft revision', async () => {
  const f = await fixture();
  try {
    await f.workspace.enqueue(f.draft.id, { revision: f.draft.revision, confirmed: true });
    const changed = f.workspace.saveDraft(f.draft.id, { ...f.draft, title: 'Different title' });
    await assert.rejects(
      f.workspace.enqueue(changed.id, { revision: changed.revision, confirmed: true }),
      /已有进行中/,
    );
  } finally {
    f.db.close();
  }
});
test('variant attribute overrides preserve shared defaults and per-SKU titles', async () => {
  const f = await fixture();
  try {
    f.draft.attributes = [
      { id: 85, values: [{ value: 'common brand' }] },
      { id: 100, values: [{ value: 'white' }] },
    ];
    f.draft.variants[1].attributes = [{ id: 100, values: [{ value: 'green' }] }];
    f.draft.variants[1].title = 'Green box';
    const items = toOzonItems(f.draft);
    assert.equal(items[0].attributes.find((a) => a.id === 100).values[0].value, 'white');
    assert.equal(items[1].attributes.find((a) => a.id === 100).values[0].value, 'green');
    assert.equal(items[1].attributes.find((a) => a.id === 85).values[0].value, 'common brand');
    assert.equal(items[1].name, 'Green box');
  } finally {
    f.db.close();
  }
});
mkdirSync(path.join(ROOT, 'tmp'), { recursive: true });
async function fixture(options = {}) {
  const root = mkdtempSync(path.join(ROOT, 'tmp', 'test-'));
  const db = await openDatabase(root);
  const workspace = new Workspace(db, options);
  workspace.seedDemo();
  return { root, db, workspace, draft: workspace.drafts()[0] };
}

test('collection deduplicates source products while preserving existing draft snapshots', async () => {
  const f = await fixture();
  try {
    const p = f.workspace.products()[0];
    const result = f.workspace.collect({ ...p, title: 'Updated source title' });
    assert.equal(result.updated, true);
    assert.equal(f.workspace.products().length, 1);
    assert.notEqual(f.workspace.drafts()[0].sourceTitle, 'Updated source title');
  } finally {
    f.db.close();
  }
});
test('draft saving requires the current revision', async () => {
  const f = await fixture();
  try {
    const updated = f.workspace.saveDraft(f.draft.id, { ...f.draft, title: 'New title' });
    assert.equal(updated.revision, f.draft.revision + 1);
    assert.throws(() => f.workspace.saveDraft(f.draft.id, f.draft), /已在另一个页面更新/);
  } finally {
    f.db.close();
  }
});
test('draft recycle preserves source and job snapshots, rejects stale edits, and restores at a new revision', async () => {
  const f = await fixture();
  try {
    const source = f.workspace.products();
    await f.workspace.enqueue(f.draft.id, { revision: f.draft.revision, confirmed: true });
    assert.throws(() => f.workspace.deleteDraft(f.draft.id, { revision: f.draft.revision }), /发布任务/);
    await f.workspace.tick();
    const jobs = f.workspace.jobs();
    assert.throws(() => f.workspace.deleteDraft(f.draft.id, { revision: 0 }), /更新/);
    f.workspace.deleteDraft(f.draft.id, { revision: f.draft.revision });
    assert.equal(f.workspace.drafts().length, 0);
    const removed = f.workspace.drafts(true)[0];
    assert.ok(removed.deletedAt);
    assert.equal(removed.revision, f.draft.revision + 1);
    assert.throws(() => f.workspace.saveDraft(f.draft.id, f.draft), /回收站/);
    await assert.rejects(f.workspace.validate(f.draft.id), /回收站/);
    await assert.rejects(f.workspace.enqueue(f.draft.id, { revision: removed.revision, confirmed: true }), /回收站/);
    assert.deepEqual(f.workspace.products(), source);
    assert.deepEqual(f.workspace.jobs(), jobs);
    assert.throws(() => f.workspace.deleteDraft(f.draft.id, { revision: f.draft.revision }, true), /更新/);
    f.workspace.deleteDraft(f.draft.id, { revision: removed.revision }, true);
    const restored = f.workspace.draft(f.draft.id);
    assert.equal(restored.revision, f.draft.revision + 2);
    assert.deepEqual(restored.variants, f.draft.variants);
    assert.equal(f.workspace.drafts(true).length, 0);
  } finally { f.db.close(); }
});

test('an active workflow keeps its draft until it is cancelled or completed', async () => {
  const f = await fixture();
  try {
    f.db.prepare('INSERT INTO workflows VALUES (?,1,?,?,?,?)').run('workflow-delete-test', 'awaiting_publish_review', JSON.stringify({ draftId: f.draft.id }), 'now', 'now');
    assert.throws(() => f.workspace.deleteDraft(f.draft.id, { revision: f.draft.revision }), /工作流/);
    f.db.prepare("UPDATE workflows SET status='cancelled' WHERE id=?").run('workflow-delete-test');
    f.workspace.deleteDraft(f.draft.id, { revision: f.draft.revision });
    assert.equal(f.workspace.drafts().length, 0);
    assert.ok(f.workspace.draft(f.draft.id, true).deletedAt);
  } finally { f.db.close(); }
});
test('bulk draft deletion is atomic, revision checked and rejects duplicate selections', async () => {
  const f = await fixture();
  try {
    const second = f.workspace.createDraft(f.draft.product_id, f.draft.storeId);
    const items = [f.draft, second].map(({ id, revision }) => ({ id, revision }));
    const events = f.workspace.state().events;
    assert.throws(() => f.workspace.deleteDrafts([items[0], { ...items[1], revision: 0 }]), /更新/);
    assert.equal(f.workspace.drafts().length, 2);
    assert.deepEqual(f.workspace.state().events, events, 'failed batch rolls back deletion events');
    assert.throws(() => f.workspace.deleteDrafts([items[0], items[0]]), /重复/);
    assert.throws(() => f.workspace.deleteDrafts([]), /选择/);
    assert.deepEqual(f.workspace.deleteDrafts(items), { ok: true, count: 2 });
    assert.equal(f.workspace.drafts().length, 0);
    assert.equal(f.workspace.drafts(true).length, 2);
    assert.equal(f.workspace.products().length, 1);
  } finally { f.db.close(); }
});
test('publish requires explicit confirmation and is idempotent for one revision', async () => {
  const f = await fixture();
  try {
    await assert.rejects(f.workspace.enqueue(f.draft.id, { revision: f.draft.revision }), /确认/);
    const [a, b] = await Promise.all([
      f.workspace.enqueue(f.draft.id, { revision: f.draft.revision, confirmed: true }),
      f.workspace.enqueue(f.draft.id, { revision: f.draft.revision, confirmed: true }),
    ]);
    assert.equal(a.id, b.id);
    assert.equal(f.workspace.jobs().length, 1);
    f.workspace.saveDraft(f.draft.id, { ...f.draft, title: 'Later edit' });
    await f.workspace.tick();
    const job = f.workspace.jobs()[0];
    assert.equal(job.status, 'simulated');
    assert.equal(job.snapshot.title, f.draft.title);
  } finally {
    f.db.close();
  }
});
test('a revision changed during async validation is not published', async () => {
  const f = await fixture();
  try {
    const original = f.workspace.validate.bind(f.workspace);
    f.workspace.validate = async (id) => {
      const result = await original(id);
      f.workspace.saveDraft(id, { ...f.workspace.draft(id), title: 'Racing edit' });
      return result;
    };
    await assert.rejects(
      f.workspace.enqueue(f.draft.id, { revision: f.draft.revision, confirmed: true }),
      /更新/,
    );
    assert.equal(f.workspace.jobs().length, 0);
  } finally {
    f.db.close();
  }
});
test('validation checks local photos, SKU duplicates, units and dictionary requirements', () => {
  const draft = {
    title: 'A',
    description: 'B',
    categoryId: 1,
    typeId: 2,
    images: ['/media/image.jpg'],
    variants: [
      { sku: 'same', price: 5, stock: 1 },
      { sku: 'same', price: 0, stock: -1 },
    ],
    weight: 0,
    width: 1,
    height: 2,
    depth: 3,
    currency: 'RUB',
    attributes: [{ id: 8, values: [{ value: 'text' }] }],
    sourceReviewed: false,
  };
  const errors = validateDraft(draft, { mode: 'live', currency: 'RUB' }, [
    { id: 8, is_required: true, dictionary_id: 88, name: 'Color' },
  ]);
  assert.ok(
    ['images', 'variants', 'weight', 'sourceReviewed', 'attributes'].every((field) =>
      errors.some((e) => e.field === field),
    ),
  );
});
test('ambiguous submission is retained and never automatically resubmitted', async () => {
  let calls = 0;
  const f = await fixture({
    adapterFactory: () => ({
      attributes: async () => ({ result: [] }),
      publish: async () => {
        calls++;
        throw new Error('request timeout');
      },
    }),
  });
  try {
    const s = f.workspace.stores()[0];
    f.db
      .prepare('UPDATE stores SET body=? WHERE id=?')
      .run(JSON.stringify({ ...s, mode: 'live', hasKey: true }), s.id);
    const d = f.workspace.saveDraft(f.draft.id, {
      ...f.draft,
      images: ['https://example.com/product.jpg'],
    });
    await f.workspace.enqueue(d.id, { revision: d.revision, confirmed: true });
    await f.workspace.tick();
    await f.workspace.tick();
    assert.equal(calls, 1);
    assert.equal(f.workspace.jobs()[0].status, 'uncertain');
  } finally {
    f.db.close();
  }
});
test('interrupted submitting jobs recover as uncertain; queued jobs survive restart', async () => {
  const f = await fixture();
  try {
    await f.workspace.enqueue(f.draft.id, { revision: f.draft.revision, confirmed: true });
    const j = f.workspace.jobs()[0];
    f.db.prepare("UPDATE jobs SET status='submitting' WHERE id=?").run(j.id);
    const recovered = new Workspace(f.db);
    assert.equal(recovered.jobs()[0].status, 'uncertain');
    await recovered.tick();
    assert.equal(recovered.jobs()[0].status, 'uncertain');
  } finally {
    f.db.close();
  }
});
test('API accepted and import complete do not imply on-sale', () => {
  assert.equal(importState({ result: { items: [] } }), 'submitted');
  assert.equal(
    importState({ result: { items: [{ status: 'imported', errors: [] }] } }),
    'imported',
  );
  assert.equal(importState({ result: { items: [{ status: 'failed', errors: [{}] }] } }), 'failed');
});
test('Ozon mapping preserves g/mm, currency, offer IDs and description attribute', async () => {
  const f = await fixture();
  try {
    const items = toOzonItems(f.draft);
    assert.equal(items.length, 2);
    assert.equal(items[0].weight_unit, 'g');
    assert.equal(items[0].dimension_unit, 'mm');
    assert.equal(items[0].currency_code, 'RUB');
    assert.equal(items[0].price, '590.00');
    assert.equal(
      items[0].attributes.find((a) => a.id === 4191).values[0].value,
      f.draft.description,
    );
    let request;
    const adapter = new OzonAdapter({
      clientId: '1',
      apiKey: 'test-only',
      transport: async (url, options) => {
        request = { url, options };
        return { ok: true, json: async () => ({ result: { task_id: 123 } }) };
      },
    });
    await adapter.publish(f.draft);
    assert.equal(request.url, 'https://api-seller.ozon.ru/v3/product/import');
    assert.equal(request.options.headers['Client-Id'], '1');
  } finally {
    f.db.close();
  }
});
test('pricing rejects impossible margin and handles currency conversion', () => {
  assert.equal(calculatePrice({ cost: 10, shipping: 5, exchange: 10, rate: 20, margin: 30 }), 300);
  assert.equal(calculatePrice({ cost: 10, rate: 80, margin: 20 }), null);
  assert.equal(calculatePrice({ cost: -1 }), null);
});
test('backup yields a readable independent database and image copy', async () => {
  const f = await fixture();
  try {
    writeFileSync(path.join(f.root, 'media', 'test.jpg'), 'local-image');
    const backup = await createBackup(f.db, f.root);
    const copy = new DatabaseSync(path.join(backup.path, 'workspace.sqlite'));
    assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM products').get().n, 1);
    assert.equal(copy.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    copy.close();
    assert.equal(readFileSync(path.join(backup.path, 'media', 'test.jpg'), 'utf8'), 'local-image');
    assert.equal(JSON.parse(readFileSync(path.join(backup.path, 'manifest.json'))).schema, migrations.at(-1).version);
  } finally {
    f.db.close();
  }
});
test('newer database schemas fail safely without downgrade', async () => {
  const root = mkdtempSync(path.join(ROOT, 'tmp', 'future-'));
  const db = await openDatabase(root);
  db.exec('PRAGMA user_version=999');
  db.close();
  await assert.rejects(openDatabase(root), /数据库版本高于程序/);
});
test('saved keys are never returned to frontend state or events', async () => {
  const f = await fixture({ vault: async (_a, v) => `encrypted:${v.length}` });
  try {
    await f.workspace.saveStore({
      name: 'Test',
      mode: 'live',
      currency: 'CNY',
      clientId: ' 123 ',
      apiKey: 'do-not-return-this',
    });
    const result = JSON.stringify(f.workspace.state());
    assert.equal(f.workspace.stores().find(s=>s.name==='Test').clientId, '123');
    assert.ok(!result.includes('do-not-return-this'));
    assert.ok(!result.includes('encrypted:'));
    assert.ok(f.workspace.stores().some((s) => s.hasKey));
  } finally {
    f.db.close();
  }
});
test('DPAPI encrypts and round-trips without storing plaintext', async () => {
  const plaintext = 'test-fixture-only';
  const encoded = await vault('protect', plaintext);
  assert.ok(!encoded.includes(plaintext));
  assert.equal(await vault('unprotect', encoded), plaintext);
});
test('HTTP API rejects CSRF, wrong Host and unauthorized extension while paired capture succeeds', async () => {
  const root = mkdtempSync(path.join(ROOT, 'tmp', 'http-'));
  const port = 4798;
  const app = await createApp({ root, port, startWorker: false });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  try {
    const base = `http://127.0.0.1:${port}`;
    const request = (url, options = {}) => fetch(base + url, options);
    assert.equal((await request('/api/state')).status, 401);
    assert.equal(
      (await request('/api/session', { headers: { Origin: 'https://evil.example' } })).status,
      403,
    );
    assert.equal(
      await new Promise((resolve) => {
        http.get(base + '/api/health', { headers: { Host: 'evil.example' } }, (res) => {
          res.resume();
          resolve(res.statusCode);
        });
      }),
      403,
    );
    const { token } = await (await request('/api/session')).json();
    const headers = { 'Content-Type': 'application/json', 'X-Workspace-Token': token };
    const sys = await (await request('/api/system', { headers })).json();
    assert.equal((await request('/api/demo', { method: 'POST', headers, body: '{}' })).status, 200);
    const checkPairing = pairingToken => request('/api/pairing/check', {
      method: 'POST',
      headers: { Origin: 'chrome-extension://' + 'a'.repeat(32), 'X-Pairing-Token': pairingToken },
    });
    assert.equal((await checkPairing('wrong')).status, 401);
    assert.deepEqual(await (await checkPairing(sys.pairingToken)).json(), {ok:true});
    const product = {
      source: 'manual',
      title: 'API product',
      images: [],
      variants: [{ sku: 'test', cost: 1 }],
    };
    assert.equal(
      (
        await request('/api/collect', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'chrome-extension://' + 'a'.repeat(32),
            'X-Pairing-Token': 'wrong',
          },
          body: JSON.stringify(product),
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await request('/api/collect', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'chrome-extension://' + 'a'.repeat(32),
            'X-Pairing-Token': sys.pairingToken,
          },
          body: JSON.stringify(product),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await request('/api/media', {
          method: 'POST',
          headers,
          body: JSON.stringify({ data: 'data:image/png;base64,PHNjcmlwdD4=' }),
        })
      ).status,
      400,
    );
  } finally {
    await app.close();
  }
});
