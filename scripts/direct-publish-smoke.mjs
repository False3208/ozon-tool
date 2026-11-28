import { mkdtempSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createApp } from '../apps/server/main.mjs';
import { ROOT } from '../apps/server/database.mjs';
import { OzonAdapter } from '../packages/platforms/ozon.mjs';
const { chromium } = await import('playwright');
const calls = [];
const adapter = new OzonAdapter({
  clientId: '123', apiKey: 'fixture-only',
  transport: async (url, init) => {
    const endpoint = new URL(url).pathname;
    const body = JSON.parse(init.body);
    calls.push({ endpoint, body });
    if (endpoint === '/v1/description-category/attribute')
      return { ok: true, json: async () => ({ result: [{ id: 85, name: '品牌', is_required: true, dictionary_id: 7 }, {id:10096,name:'商品颜色',is_required:true,is_collection:true,dictionary_id:8}] }) };
    if (endpoint === '/v1/description-category/attribute/values' || endpoint === '/v1/description-category/attribute/values/search')
      return { ok: true, json: async () => ({ result: body.attribute_id===10096 ? [{id:456,value:'красный'}] : [{id:123,value:'测试品牌'}] }) };
    if (endpoint === '/v3/product/import')
      return { ok: true, json: async () => ({ result: { task_id: 12345 } }) };
    throw Error(`Unexpected mock endpoint: ${endpoint}`);
  },
});
const app = await createApp({
  root: mkdtempSync(path.join(ROOT, 'tmp', 'direct-publish-')), port: 4820, startWorker: false,
  workspaceOptions: { adapterFactory: () => adapter },
});
await new Promise(resolve => app.server.listen(4820, '127.0.0.1', resolve));
let browser;
try {
  app.service.seedDemo();
  const store = app.service.stores()[0];
  const body = JSON.parse(app.db.prepare('SELECT body FROM stores WHERE id=?').get(store.id).body);
  app.db.prepare('UPDATE stores SET body=? WHERE id=?').run(JSON.stringify({ ...body, mode: 'live', clientId: '123', name: '模拟真实店铺' }), store.id);
  let draft = app.service.drafts()[0];
  draft = app.service.saveDraft(draft.id, { ...draft, images: ['https://assets.invalid/fixture.svg'],
    variants: draft.variants.map(v => ({ ...v, price: 0 })) });
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  const errors = [], external = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route(/^https?:\/\//, route => {
    if (new URL(route.request().url()).hostname === '127.0.0.1') return route.continue();
    if (route.request().url() === 'https://assets.invalid/fixture.svg')
      return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>' });
    external.push(route.request().url());
    return route.abort();
  });
  await page.goto('http://127.0.0.1:4820/#drafts');
  await page.getByRole('button', { name: '编辑与校验', exact: true }).click();
  await page.getByRole('button', { name: '保存、校验并发布', exact: true }).click();
  await page.locator('#pane-check').getByText(/售价必须大于 0/).first().waitFor();
  assert.equal(app.service.jobs().length, 0);
  assert.equal(calls.filter(c => c.endpoint === '/v3/product/import').length, 0);
  draft = app.service.draft(draft.id);
  draft = app.service.saveDraft(draft.id, { ...draft, variants: draft.variants.map(v => ({ ...v, price: 150 })) });
  await page.reload();
  await page.getByRole('button', { name: '编辑与校验', exact: true }).click();
  await page.getByText('点击发布将提交到 Ozon；导入后在发布任务中确认仓库库存。', { exact: true }).waitFor();
  await page.getByRole('button', { name: '保存、校验并发布', exact: true }).click();
  await page.getByText('查看未匹配信息 / 自行修改', {exact:true}).click();
  await page.getByRole('heading', { name: '补齐发布必填信息', exact: true }).waitFor();
  assert.equal(app.service.jobs().length, 0);
  assert.equal(await page.locator('.repair-field').count(), 2);
  // A subsequent source capture supplies the missing fact. No manual field input is needed.
  const product = app.service.products().find(p=>p.id===draft.product_id);
  app.service.collect({...product,sourceAttributes:[{name:'品牌',value:'测试品牌'}],variants:product.variants.map(v=>({...v,sourceAttributes:[{name:'颜色',value:'酒红色'}]}))});
  assert.equal(app.service.draft(draft.id).attributes[0].values[0].dictionary_value_id, undefined);
  await page.screenshot({path:path.join(ROOT,'tmp','required-repair.png'),fullPage:true});
  await page.getByRole('button', { name: '保存、校验并发布', exact: true }).click();
  await page.getByRole('heading', { name: '发布任务', exact: true }).waitFor();
  assert.equal(await page.getByRole('dialog', { name: '确认提交到 Ozon' }).count(), 0);
  assert.equal(app.service.jobs().length, 1);
  const queued = app.service.jobs()[0];
  assert.equal(queued.mode, 'live');
  assert.equal(queued.status, 'queued');
  assert.equal(queued.revision, draft.revision + 3);
  assert.deepEqual(queued.snapshot.variants.map(v=>v.price), draft.variants.map(v=>v.price));
  assert.ok(queued.snapshot.variants.every(v=>v.attributes.find(a=>a.id===85)?.values[0].dictionary_value_id===123));
  assert.ok(queued.snapshot.variants.every(v=>v.attributes.find(a=>a.id===10096)?.values[0].dictionary_value_id===456));
  await app.service.tick();
  const submitted = app.service.jobs()[0];
  assert.equal(submitted.status, 'submitted');
  assert.equal(submitted.remote_id, '12345');
  const imports = calls.filter(c => c.endpoint === '/v3/product/import');
  assert.equal(imports.length, 1);
  assert.equal(imports[0].body.items[0].price, '150.00');
  assert.equal(imports[0].body.items[0].offer_id, draft.variants[0].sku);
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log('PASS: live-mode UI validates then enqueues and navigates automatically; invalid price blocks; exact snapshot reaches MOCK Ozon transport once. No real Ozon requests.');
} finally {
  await browser?.close();
  await app.close();
}
