import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { createApp } from '../apps/server/main.mjs';
import { ROOT, createBackup } from '../apps/server/database.mjs';
import { makeProduct } from '../packages/pricing-workbench/lib/pricing.ts';
test('pricing API requires workspace authority, preserves drafts, rejects stale previews, and includes ledger in backups', async () => {
  const root = mkdtempSync(path.join(ROOT, 'tmp', 'test-pricing-api-')),
    port = 4806;
  const app = await createApp({ root, port, startWorker: false });
  await new Promise((resolve) => app.server.listen(port, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${port}`;
  try {
    const { token } = await (await fetch(base + '/api/session')).json();
    const call = (route, data) =>
      fetch(base + route, {
        method: data ? 'POST' : 'GET',
        headers: { 'X-Workspace-Token': token, 'Content-Type': 'application/json' },
        ...(data ? { body: JSON.stringify(data) } : {}),
      });
    assert.equal((await fetch(base + '/api/pricing/listings')).status, 401);
    assert.equal(
      (
        await fetch(base + '/api/pricing/listings', {
          headers: { Origin: 'https://other.example', 'X-Workspace-Token': token },
        })
      ).status,
      403,
    );
    assert.equal((await call('/api/pricing/listings')).status, 200);
    const frame = await fetch(base + '/pricing-tool/');
    assert.equal(frame.status, 200);
    assert.match(frame.headers.get('content-security-policy'), /frame-ancestors 'self'/);
    assert.match(
      (await fetch(base)).headers.get('content-security-policy'),
      /frame-ancestors 'none'/,
    );
    app.service.seedDemo();
    const draft = app.service.drafts()[0];
    const product = {
      ...makeProduct(true),
      name: '接口测试商品',
      commissionStatus: 'manual',
      chinaTax: 0,
      importTax: 0,
    };
    const response = await call('/api/pricing/preview', { draft, product });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).rows.length, draft.variants.length);
    assert.deepEqual(app.service.draft(draft.id), draft);
    assert.equal(
      (await call('/api/pricing/preview', { draft, product: { ...product, chinaTax: null } }))
        .status,
      400,
    );
    app.service.saveDraft(draft.id, draft);
    assert.equal((await call('/api/pricing/preview', { draft, product })).status, 409);
    const item = {
      id: 'pricing-ledger-item-1',
      revision: 0,
      shop: '测试台账',
      sku: 'TEST-1',
      status: 'draft',
      listedAt: '',
      ozonUrl: '',
      supplier: '',
      supplierUrl: '',
      notes: '',
      product,
    };
    const saved = await call('/api/pricing/listings', item);
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).item.revision, 1);
    const conflict = await call('/api/pricing/listings', item);
    assert.equal(conflict.status, 409);
    const backup = await createBackup(app.db, root);
    const copy = new DatabaseSync(path.join(backup.path, 'workspace.sqlite'), { readOnly: true });
    try {
      assert.equal(copy.prepare('PRAGMA user_version').get().user_version, 3);
      assert.equal(copy.prepare('SELECT count(*) n FROM listings').get().n, 1);
      assert.equal(copy.prepare('SELECT count(*) n FROM listing_revisions').get().n, 1);
      assert.equal(copy.prepare('SELECT count(*) n FROM drafts').get().n, 1);
    } finally {
      copy.close();
    }
    assert.equal(app.service.jobs().length, 0);
  } finally {
    await app.close();
  }
});
