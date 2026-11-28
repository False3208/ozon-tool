import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import path from 'node:path';
import {createApp} from '../apps/server/main.mjs';
import {ROOT} from '../apps/server/database.mjs';
import {procurementWorkbook} from '../apps/server/procurement-export.mjs';
import {commandUrl} from '../apps/extension/lib/automation.ts';

test('bridge credentials cannot approve, create drafts or read private workspace; UI cannot bypass workflow review', async () => {
  const root = mkdtempSync(path.join(ROOT, 'tmp', 'test-workflow-http-'));
  const port = 4803, origin = 'chrome-extension://' + 'a'.repeat(32);
  const app = await createApp({root, port, startWorker: false});
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${port}/api`;
  try {
    const {token} = await (await fetch(`${base}/session`)).json();
    const pairing = app.service.setting('pairingToken');
    const ui = async (url, data) => fetch(`${base}${url}`, {method: data ? 'POST' : 'GET', headers: {'X-Workspace-Token': token, 'Content-Type': 'application/json'}, ...(data ? {body: JSON.stringify(data)} : {})});
    const extension = async (url, data = {}) => fetch(`${base}${url}`, {method: 'POST', headers: {Origin: origin, 'X-Pairing-Token': pairing, 'Content-Type': 'application/json'}, body: JSON.stringify(data)});
    assert.equal((await extension('/workflows')).status, 403);
    assert.equal((await extension('/state')).status, 403);
    assert.equal((await ui('/agent-bridge/claim', {})).status, 403);
    assert.equal((await extension('/agent-bridge/claim')).status, 200);
    const store = await app.service.saveStore({name: '隔离演练', mode: 'demo', currency: 'RUB'});
    let workflow = await (await ui('/workflows', {name: 'HTTP 工作流', requirements: '收纳盒', keywords: '收纳盒', storeId: store.id})).json();
    await app.workflows.tick();
    const search = await (await extension('/agent-bridge/claim')).json();
    const url = 'https://detail.1688.com/offer/1234.html';
    assert.equal((await extension('/agent-bridge/complete', {...search, result: {candidates: [{url, title: '收纳盒'}]}})).status, 200);
    const capture = await (await extension('/agent-bridge/claim')).json();
    await extension('/agent-bridge/complete', {...capture, result: {product: {source: '1688', url, title: '收纳盒', images: [], variants: [{sku: 'A', name: '白色', cost: 12}]}}});
    workflow = app.workflows.get(workflow.id);
    const productId = workflow.candidates[0].productId;
    assert.equal((await ui('/drafts', {productId, storeId: store.id})).status, 409);
    assert.equal((await extension(`/workflows/${workflow.id}/review-source`, {revision: workflow.revision, confirmed: true, productId, variantSkus: ['A']})).status, 403);
    assert.equal((await ui(`/workflows/${workflow.id}/review-source`, {revision: workflow.revision, confirmed: false, productId, variantSkus: ['A']})).status, 400);
    await ui(`/workflows/${workflow.id}/review-source`, {revision: workflow.revision, confirmed: true, productId, variantSkus: ['A']});
    await app.workflows.tick();
    workflow = app.workflows.get(workflow.id);
    assert.equal(workflow.status, 'blocked'); // No local model was configured in this fixture.
    assert.equal((await ui(`/drafts/${workflow.draftId}/publish`, {revision: 1, confirmed: true})).status, 409);
    assert.equal(app.service.jobs().length, 0);
    const file = await ui('/procurement/export');
    assert.match(file.headers.get('content-type'), /spreadsheetml/);
    assert.equal(Buffer.from(await file.arrayBuffer()).subarray(0, 4).toString('hex'), '504b0304');
    // A cancelled, unapproved candidate is no longer held by the agent workflow.
    let abandoned = app.workflows.create({name: '取消后手工处理', requirements: '收纳盒', keywords: '收纳盒', storeId: store.id});
    await app.workflows.tick();
    let command = app.workflows.claim();
    await app.workflows.complete({...command, result: {candidates: [{url: 'https://detail.1688.com/offer/5678.html', title: '其他货源'}]}});
    command = app.workflows.claim();
    await app.workflows.complete({...command, result: {product: {source: '1688', url: 'https://detail.1688.com/offer/5678.html', title: '其他货源', images: [], variants: [{sku: 'B', name: '蓝色', cost: 12}]}}});
    abandoned = app.workflows.get(abandoned.id);
    await app.workflows.act(abandoned.id, 'cancel', {revision: abandoned.revision});
    assert.equal((await ui('/drafts', {productId: abandoned.candidates[0].productId, storeId: store.id})).status, 200);
  } finally {await app.close();}
});

test('Excel export uses OOXML text cells so SKU and formula-like supplier data remain text', () => {
  const buffer = procurementWorkbook([{productTitle: '=HYPERLINK("https://example.com")', sourceSku: '00000000000000000001', sourceVariant: '<white>&blue', sourceUrl: 'https://example.com/?a=1&b=2'}]);
  const files = new Map();
  let offset = 0;
  while (buffer.readUInt32LE(offset) === 0x04034b50) {
    const size = buffer.readUInt32LE(offset + 18), length = buffer.readUInt16LE(offset + 26);
    const start = offset + 30 + length;
    files.set(buffer.subarray(offset + 30, start).toString(), buffer.subarray(start, start + size).toString());
    offset = start + size;
  }
  assert.equal(files.size, 5);
  const sheet = files.get('xl/worksheets/sheet1.xml');
  assert.match(sheet, /t="inlineStr"/);
  assert.ok(!sheet.includes('<f>'));
  assert.match(sheet, /00000000000000000001/);
  assert.match(sheet, /&lt;white&gt;&amp;blue/);
  assert.match(sheet, /=HYPERLINK/);
});

test('automation command URL restricts targets to safe 1688 endpoints', () => {
  assert.match(commandUrl({kind: 'search1688', payload: {keywords: '收纳盒'}}), /^https:\/\/s\.1688\.com\//);
  for (const url of ['http://detail.1688.com/offer/1.html', 'https://detail.1688.com.evil.test/offer/1.html', 'https://u:p@detail.1688.com/offer/1.html', 'https://detail.1688.com:123/offer/1.html', 'http://127.0.0.1:4780/api/session']) {
    assert.throws(() => commandUrl({kind: 'capture1688', payload: {url}}));
  }
});
