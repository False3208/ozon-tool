import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase, ROOT, migrations } from '../apps/server/database.mjs';
import { Workspace } from '../apps/server/service.mjs';
import { WorkflowService } from '../apps/server/workflows.mjs';

const sample = (id = '123456') => ({ source: '1688', url: `https://detail.1688.com/offer/${id}.html`, title: '桌面收纳盒', description: '两种规格的桌面收纳盒', images: ['https://example.com/product.jpg'], variants: [{ sku: 'WHITE', name: '白色', cost: 12, supplierStock: 999, stock: 999 }, { sku: 'BLUE', name: '蓝色', cost: 14, stock: 20 }], packaging: { weight: 100, length: 200, width: 100, height: 50, weightUnit: 'g', dimensionUnit: 'mm' } });
const fakeTranslation = async (_url, options) => {
  const input = JSON.parse(JSON.parse(options.body).messages[1].content);
  return { ok: true, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ texts: input.texts.map((_, i) => i ? 'Органайзер для хранения вещей' : 'Органайзер') }) } }] }) };
};
async function fixture(options = {}) {
  mkdirSync(path.join(ROOT, 'tmp'), { recursive: true });
  const root = mkdtempSync(path.join(ROOT, 'tmp', 'test-workflows-'));
  const db = await openDatabase(root);
  const workspace = new Workspace(db, { translationFetch: fakeTranslation, ...options });
  const store = await workspace.saveStore({ name: '演练工作流', mode: 'demo', currency: 'RUB' });
  const flows = new WorkflowService(workspace, { root });
  return { root, db, workspace, flows, store };
}
async function capture(f, input = {}) {
  let workflow = f.flows.create({ name: '选品测试', requirements: '收纳盒', keywords: '收纳盒', storeId: f.store.id, ...input });
  await f.flows.tick();
  const search = f.flows.claim();
  assert.equal(search.kind, 'search1688');
  assert.equal(f.flows.claim(), null);
  await f.flows.complete({ ...search, result: { candidates: [{ url: sample().url, title: '收纳盒' }] } });
  const command = f.flows.claim();
  await f.flows.complete({ ...command, result: { product: sample() } });
  workflow = f.flows.get(workflow.id);
  assert.equal(workflow.status, 'awaiting_source_review');
  return { workflow, search, command };
}
async function approve(f, workflow) {
  return f.flows.act(workflow.id, 'review-source', { revision: workflow.revision, confirmed: true, productId: workflow.candidates[0].productId, variantSkus: ['WHITE'] });
}
function configure(f, baseUrl = 'http://127.0.0.1:11434/v1') {
  f.workspace.setSetting('translationProvider:custom', { baseUrl, model: 'local-test', secret: null });
}
function fillDraft(f, workflow) {
  const d = f.workspace.draft(workflow.draftId);
  return f.workspace.saveDraft(d.id, { ...d, description: d.description || 'Описание органайзера', categoryId: 100, typeId: 101, attributes: [{ id: 85, values: [{ value: 'Нет бренда' }] }], variants: d.variants.map((v) => ({ ...v, price: 100 })) });
}

test('migration appends durable workflow tables and preserves v1 user data with backup', async () => {
  const root = mkdtempSync(path.join(ROOT, 'tmp', 'test-workflow-upgrade-'));
  mkdirSync(path.join(root, 'data'));
  const old = new DatabaseSync(path.join(root, 'data', 'workspace.sqlite'));
  old.exec(migrations[0].sql);
  old.exec('PRAGMA user_version=1');
  old.prepare('INSERT INTO settings VALUES (?,?)').run('existing', '"preserved"');
  old.close();
  const db = await openDatabase(root);
  try {
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, migrations.at(-1).version);
    assert.equal(db.prepare('SELECT value FROM settings WHERE key=?').get('existing').value, '"preserved"');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM workflow_approvals').get().n, 0);
    assert.ok(existsSync(path.join(root, 'backups')) && readdirSync(path.join(root, 'backups')).some((n) => n.startsWith('before-migration-')));
  } finally { db.close(); }
});

test('two reviews preserve selected snapshot, independent zero-stock draft and purchase SKU mapping', async () => {
  const f = await fixture();
  try {
    configure(f);
    let { workflow } = await capture(f);
    const approvalInput = { revision: workflow.revision, confirmed: true, productId: workflow.candidates[0].productId, variantSkus: ['WHITE'] };
    await assert.rejects(f.flows.act(workflow.id, 'review-source', { ...approvalInput, confirmed: false }), /确认/);
    await assert.rejects(f.flows.act(workflow.id, 'review-source', { ...approvalInput, variantSkus: ['MISSING'] }), /不存在/);
    workflow = await f.flows.act(workflow.id, 'review-source', approvalInput);
    const originalApproval = structuredClone(workflow.sourceApproval);
    f.workspace.collect({ ...sample(), title: '重新采集的其他标题', variants: [{ sku: 'NEW', name: '新款', cost: 99 }] });
    await f.flows.tick();
    workflow = f.flows.get(workflow.id);
    assert.equal(workflow.status, 'awaiting_final_review');
    let d = f.workspace.draft(workflow.draftId);
    assert.equal(d.sourceTitle, sample().title);
    assert.equal(d.variants.length, 1);
    assert.equal(d.variants[0].stock, 999);
    assert.equal(d.variants[0].cost, 12);
    assert.equal(d.variants[0].supplierStock, 999);
    assert.deepEqual(workflow.sourceApproval, originalApproval);
    assert.equal(f.flows.canPublishDraft(d.id), false);
    assert.equal(f.flows.canPublishDraft('manual-unlinked-draft'), true);
    assert.equal(f.workspace.jobs().length, 0);
    d = fillDraft(f, workflow);
    await assert.rejects(f.flows.act(workflow.id, 'review-publish', { revision: workflow.revision, confirmed: true, draftRevision: d.revision, imagesReviewed: false }), /图片/);
    await assert.rejects(f.flows.act(workflow.id, 'review-publish', { revision: workflow.revision, confirmed: true, draftRevision: d.revision - 1, imagesReviewed: true }), /版本/);
    workflow = await f.flows.act(workflow.id, 'review-publish', { revision: workflow.revision, confirmed: true, draftRevision: d.revision, imagesReviewed: true });
    assert.equal(workflow.status, 'publishing');
    assert.equal(f.workspace.jobs().length, 1);
    await assert.rejects(f.flows.act(workflow.id, 'review-publish', { revision: workflow.revision, confirmed: true, draftRevision: d.revision, imagesReviewed: true }), /复审/);
    assert.equal(f.workspace.jobs().length, 1);
    const row = f.flows.exportRows()[0];
    assert.equal(row.sourceSku, 'WHITE');
    assert.equal(row.salesSku, d.variants[0].sku);
    assert.equal(row.cost, 12);
    assert.equal(row.quantity, 0);
    assert.deepEqual(f.workspace.jobs()[0].snapshot, workflow.publishApproval.snapshot);
    await f.workspace.tick();
    await f.flows.tick();
    assert.equal(f.flows.get(workflow.id).status, 'completed');
  } finally { f.db.close(); }
});

test('source changes before approval reject stale snapshot and provide fresh search recovery', async () => {
  const f = await fixture();
  try {
    const { workflow } = await capture(f);
    f.workspace.collect({ ...sample(), variants: [{ sku: 'WHITE', name: '变更规格', cost: 50 }] });
    await assert.rejects(approve(f, workflow), /已更改/);
    let next = f.flows.get(workflow.id);
    assert.equal(next.status, 'blocked');
    assert.equal(next.sourceApproval, null);
    next = await f.flows.act(next.id, 'resume', { revision: next.revision });
    assert.equal(next.status, 'queued');
    await f.flows.tick();
    assert.equal(f.flows.claim().kind, 'search1688');
  } finally { f.db.close(); }
});

test('pause, cancellation, stale revision, wrong lease and duplicate receipts cannot advance commands', async () => {
  const f = await fixture();
  try {
    let workflow = f.flows.create({ name: '暂停', requirements: '收纳', storeId: f.store.id });
    await f.flows.tick();
    let command = f.flows.claim();
    await assert.rejects(f.flows.complete({ ...command, leaseToken: 'wrong', result: { candidates: [] } }), /租约/);
    await assert.rejects(f.flows.act(workflow.id, 'pause', { revision: workflow.revision }), /版本/);
    workflow = f.flows.get(workflow.id);
    workflow = await f.flows.act(workflow.id, 'pause', { revision: workflow.revision });
    await assert.rejects(f.flows.complete({ ...command, result: { candidates: [] } }), /失效/);
    assert.equal(f.flows.claim(), null);
    workflow = await f.flows.act(workflow.id, 'resume', { revision: workflow.revision });
    await f.flows.tick();
    command = f.flows.claim();
    const receipt = { ...command, result: { candidates: [{ url: sample().url }] } };
    const result = await f.flows.complete(receipt);
    const revision = result.workflow.revision;
    assert.equal((await f.flows.complete(receipt)).duplicate, true);
    assert.equal(f.flows.get(workflow.id).revision, revision);
    await assert.rejects(f.flows.complete({ ...command, result: { candidates: [] } }), /不同结果/);
    command = f.flows.claim();
    workflow = f.flows.get(workflow.id);
    await f.flows.act(workflow.id, 'cancel', { revision: workflow.revision });
    await assert.rejects(f.flows.complete({ ...command, result: { product: sample() } }), /失效/);
    assert.equal(f.workspace.products().length, 0);
  } finally { f.db.close(); }
});

test('interrupted commands and expired leases become recoverable blocks, never automatic replay', async () => {
  const f = await fixture();
  try {
    let workflow = f.flows.create({ name: '重启', requirements: '收纳', storeId: f.store.id });
    await f.flows.tick();
    const command = f.flows.claim();
    const restarted = new WorkflowService(f.workspace, { root: f.root });
    workflow = restarted.get(workflow.id);
    assert.equal(workflow.status, 'blocked');
    assert.equal(workflow.blocker.code, 'interrupted');
    assert.equal(restarted.claim(), null);
    await assert.rejects(restarted.complete({ ...command, result: { candidates: [] } }), /失效/);
    workflow = await restarted.act(workflow.id, 'resume', { revision: workflow.revision });
    await restarted.tick();
    const next = restarted.claim();
    f.db.prepare('UPDATE workflow_browser_commands SET lease_until=? WHERE id=?').run('2000-01-01T00:00:00.000Z', next.id);
    await restarted.tick();
    assert.equal(restarted.get(workflow.id).blocker.code, 'lease-expired');
  } finally { f.db.close(); }
});

test('model not configured, cloud custom endpoint and local failure preserve original source and draft', async () => {
  for (const mode of ['missing', 'cloud', 'failure']) {
    let calls = 0;
    const f = await fixture({ translationFetch: async () => { calls++; throw new Error('offline'); } });
    try {
      if (mode !== 'missing') configure(f, mode === 'cloud' ? 'https://cloud.example.com/v1' : undefined);
      let { workflow } = await capture(f);
      workflow = await approve(f, workflow);
      await f.flows.tick();
      workflow = f.flows.get(workflow.id);
      assert.equal(workflow.status, 'blocked');
      assert.equal(workflow.blocker.resumeState, 'preparing');
      const d = f.workspace.draft(workflow.draftId);
      assert.equal(d.title, '');
      assert.equal(d.sourceTitle, sample().title);
      assert.deepEqual(d.images, sample().images);
      assert.equal(d.variants[0].stock, 999);
      assert.equal(calls, mode === 'failure' ? 1 : 0);
      configure(f);
      f.workspace.translationFetch = fakeTranslation;
      await f.flows.act(workflow.id, 'resume', { revision: workflow.revision });
      await f.flows.tick();
      assert.equal(f.flows.get(workflow.id).status, 'awaiting_final_review');
      assert.equal(f.workspace.drafts().length, 1);
    } finally { f.db.close(); }
  }
});

test('pause or editing during local model invocation rejects delayed text without overwriting content', async () => {
  for (const edit of [false, true]) {
    let finish;
    let started;
    const entered = new Promise((resolve) => { started = resolve; });
    const f = await fixture({ translationFetch: async (url, options) => { started(); return new Promise((resolve) => { finish = async () => resolve(await fakeTranslation(url, options)); }); } });
    try {
      configure(f);
      let { workflow } = await capture(f);
      await approve(f, workflow);
      const pending = f.flows.tick();
      await entered;
      workflow = f.flows.get(workflow.id);
      const d = f.workspace.draft(workflow.draftId);
      if (edit) f.workspace.saveDraft(d.id, { ...d, title: 'Ручной заголовок' });
      else await f.flows.act(workflow.id, 'pause', { revision: workflow.revision });
      await finish();
      if (edit) await pending;
      else await assert.rejects(pending, /已更新或暂停/);
      assert.equal(f.workspace.draft(d.id).title, edit ? 'Ручной заголовок' : '');
      assert.equal(f.flows.get(workflow.id).status, edit ? 'blocked' : 'paused');
    } finally { f.db.close(); }
  }
});

test('publish rejects remapped SKUs and pause during asynchronous platform validation', async () => {
  const f = await fixture();
  try {
    configure(f);
    let { workflow } = await capture(f);
    await approve(f, workflow);
    await f.flows.tick();
    workflow = f.flows.get(workflow.id);
    let d = fillDraft(f, workflow);
    d = f.workspace.saveDraft(d.id, { ...d, variants: d.variants.map((v) => ({ ...v, sku: 'WRONG-MAPPING' })) });
    await assert.rejects(f.flows.act(workflow.id, 'review-publish', { revision: workflow.revision, confirmed: true, draftRevision: d.revision, imagesReviewed: true }), /采购映射/);
    d = f.workspace.saveDraft(d.id, { ...d, variants: d.variants.map((v) => ({ ...v, sku: workflow.sourceApproval.procurementMappings[0].salesSku })) });
    let finish;
    let entered;
    const started = new Promise((resolve) => { entered = resolve; });
    const originalValidate = f.workspace.validate.bind(f.workspace);
    f.workspace.validate = async (id) => { const checked = await originalValidate(id); entered(); await new Promise((resolve) => { finish = resolve; }); return checked; };
    const pending = f.flows.act(workflow.id, 'review-publish', { revision: workflow.revision, confirmed: true, draftRevision: d.revision, imagesReviewed: true });
    await started;
    await f.flows.act(workflow.id, 'pause', { revision: workflow.revision });
    finish();
    await assert.rejects(pending, /已更新或暂停/);
    assert.equal(f.workspace.jobs().length, 0);
    assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM workflow_approvals WHERE kind='publish'").get().n, 0);
  } finally { f.db.close(); }
});

test('search bounds candidates to selected count of unique safe URLs and capture rejects target substitution', async () => {
  const f = await fixture();
  try {
    const workflow = f.flows.create({ name: '过滤', requirements: '收纳', maxCandidates: 5, storeId: f.store.id });
    await f.flows.tick();
    const search = f.flows.claim();
    assert.equal(search.payload.limit, 5);
    await f.flows.complete({ ...search, result: { candidates: [{ url: 'https://evil.example/offer/1.html' }, { url: sample().url }, { url: sample().url }, { url: sample('222222').url }, { url: sample('333333').url }, { url: sample('444444').url }] } });
    assert.equal(f.flows.get(workflow.id).candidates.length, 4);
    const command = f.flows.claim();
    await assert.rejects(f.flows.complete({ ...command, result: { product: sample('999999') } }), /目标不一致/);
    assert.equal(f.workspace.products().length, 0);
    assert.equal(f.db.prepare('SELECT status FROM workflow_browser_commands WHERE id=?').get(command.id).status, 'leased');
  } finally { f.db.close(); }
});

test('local keyword selection records provenance and pause rejects delayed selection', async () => {
  for (const pause of [false, true]) {
    let finish;
    let entered;
    const started = new Promise((resolve) => { entered = resolve; });
    const f = await fixture({ assistantFetch: async (url) => {
      assert.equal(url, 'http://127.0.0.1:11434/v1/chat/completions');
      entered();
      return new Promise((resolve) => { finish = () => resolve({ ok: true, json: async () => ({ choices: [{ message: { content: '{"keywords":["桌面收纳盒"]}' } }] }) }); });
    } });
    try {
      configure(f);
      let workflow = f.flows.create({ name: '关键词', requirements: '桌面收纳盒，不要编造销量', storeId: f.store.id });
      const pending = f.flows.tick();
      await started;
      workflow = f.flows.get(workflow.id);
      if (pause) await f.flows.act(workflow.id, 'pause', { revision: workflow.revision });
      finish();
      if (pause) {
        await assert.rejects(pending, /已更新或暂停/);
        assert.equal(f.flows.claim(), null);
      } else {
        await pending;
        workflow = f.flows.get(workflow.id);
        assert.equal(workflow.selection.provenance, 'local-model-from-user-requirements');
        assert.equal(f.flows.claim().payload.keywords, '桌面收纳盒');
      }
    } finally { f.db.close(); }
  }
});

test('job creation and second approval roll back together on audit persistence failure', async () => {
  const f = await fixture();
  try {
    configure(f);
    let { workflow } = await capture(f);
    await approve(f, workflow);
    await f.flows.tick();
    workflow = f.flows.get(workflow.id);
    const d = fillDraft(f, workflow);
    f.flows.recordApproval = () => { throw new Error('simulated disk/audit failure'); };
    await assert.rejects(f.flows.act(workflow.id, 'review-publish', { revision: workflow.revision, confirmed: true, draftRevision: d.revision, imagesReviewed: true }), /audit failure/);
    assert.equal(f.workspace.jobs().length, 0);
    assert.equal(f.flows.get(workflow.id).status, 'awaiting_final_review');
    assert.equal(f.flows.get(workflow.id).publishApproval, null);
  } finally { f.db.close(); }
});

test('existing sales SKU swaps, source linkage changes and duplicated variant identity fail final procurement review', async () => {
  const f = await fixture();
  try {
    configure(f);
    let { workflow } = await capture(f);
    await f.flows.act(workflow.id, 'review-source', { revision: workflow.revision, confirmed: true, productId: workflow.candidates[0].productId, variantSkus: ['WHITE', 'BLUE'] });
    await f.flows.tick();
    workflow = f.flows.get(workflow.id);
    const original = fillDraft(f, workflow);
    const invalid = [
      original.variants.map((v, index) => ({ ...v, sku: original.variants[1 - index].sku })),
      original.variants.map((v, index) => ({ ...v, sourceSku: original.variants[1 - index].sourceSku })),
      original.variants.map((v) => ({ ...v, workflowVariantId: original.variants[0].workflowVariantId })),
      original.variants.map(({ workflowVariantId, ...v }) => v),
    ];
    for (const variants of invalid) {
      // Exercise final approval independently of any earlier editor/save guard.
      const draft = f.workspace.draft(original.id);
      const body = JSON.parse(f.db.prepare('SELECT body FROM drafts WHERE id=?').get(draft.id).body);
      f.db.prepare('UPDATE drafts SET body=?,revision=revision+1 WHERE id=?').run(JSON.stringify({ ...body, variants }), draft.id);
      await assert.rejects(f.flows.act(workflow.id, 'review-publish', { revision: workflow.revision, confirmed: true, imagesReviewed: true, draftRevision: draft.revision + 1 }), /采购映射|规格关联/);
      assert.equal(f.workspace.jobs().length, 0);
    }
  } finally { f.db.close(); }
});

test('published procurement export contains only final approved subset and remains tied to immutable publish snapshot', async () => {
  const f = await fixture();
  try {
    configure(f);
    let { workflow } = await capture(f);
    await f.flows.act(workflow.id, 'review-source', { revision: workflow.revision, confirmed: true, productId: workflow.candidates[0].productId, variantSkus: ['WHITE', 'BLUE'] });
    await f.flows.tick();
    workflow = f.flows.get(workflow.id);
    let draft = fillDraft(f, workflow);
    assert.equal(f.flows.exportRows().length, 2);
    draft = f.workspace.saveDraft(draft.id, { ...draft, variants: [draft.variants.find((v) => v.sourceSku === 'BLUE')] });
    workflow = await f.flows.act(workflow.id, 'review-publish', { revision: workflow.revision, confirmed: true, imagesReviewed: true, draftRevision: draft.revision });
    assert.equal(workflow.sourceApproval.procurementMappings.length, 2);
    assert.deepEqual(f.flows.exportRows().map((row) => row.sourceSku), ['BLUE']);
    f.workspace.saveDraft(draft.id, { ...draft, variants: [] });
    assert.deepEqual(f.flows.exportRows().map((row) => row.sourceSku), ['BLUE']);
  } finally { f.db.close(); }
});
