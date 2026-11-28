import { mkdtempSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createApp } from '../apps/server/main.mjs';
import { ROOT } from '../apps/server/database.mjs';
import { toOzonItems } from '../packages/platforms/ozon.mjs';
const { chromium } =
  await import('playwright');
mkdirSync(path.join(ROOT, 'tmp'), { recursive: true });
const calls = [];
const app = await createApp({
  root: mkdtempSync(path.join(ROOT, 'tmp', 'assistance-ui-')),
  port: 4798,
  startWorker: false,
  workspaceOptions: {
    translationFetch: async (url, init) => {
      const target = new URL(url).searchParams.get('to');
      calls.push({ target, texts: JSON.parse(init.body) });
      const text =
        target === 'ru'
          ? ['Коробка для хранения', 'Коробка для хранения вещей.']
          : target === 'en'
            ? ['Storage box', 'A box for storing items.']
            : ['收纳盒', '用于存放物品的收纳盒。'];
      return { ok: true, json: async () => text.map((t) => ({ translations: [{ text: t }] })) };
    },
  },
});
app.service.seedDemo();
let draft = app.service.drafts()[0];
app.service.saveDraft(draft.id, {
  ...draft,
  title: '',
  description: '',
  categoryId: 0,
  typeId: 0,
  variants: draft.variants.map((v) => ({
    ...v,
    attributes: [{ id: 9163, values: [{ dictionary_value_id: 1, value: 'test-only' }] }],
  })),
});
await new Promise((resolve) => app.server.listen(4798, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const metadataRequests = [];
  page.on('request', (r) => {
    if (/\/(categories|attributes|values|suggest-category)$/.test(new URL(r.url()).pathname))
      metadataRequests.push(r.url());
  });
  // This acceptance test never accesses external services, even for images.
  await page.route('**/*', (route) =>
    new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
  );
  await page.goto('http://127.0.0.1:4798/#drafts');
  await page.getByRole('button', { name: '编辑与校验' }).click();
  assert.equal(await page.getByRole('button', { name: '加载店铺类目', exact: true }).count(), 0);
  assert.equal(
    await page.getByRole('button', { name: '自动匹配 Ozon 类目', exact: true }).count(),
    0,
  );
  await page.getByRole('button', { name: '自动填写俄语与中文对照', exact: true }).click();
  await page.getByLabel('俄语标题', { exact: true }).filter({ visible: true }).waitFor();
  await page.waitForFunction(
    () =>
      document.querySelector('input[placeholder="填写适合 Ozon 的俄语商品标题"]')?.value ===
      'Коробка для хранения',
  );
  await page.getByText('英语 · 后续平台', { exact: true }).click();
  await page.getByRole('button', { name: '自动填写英语与中文对照', exact: true }).click();
  await page.getByLabel('英语标题（本地备用，不提交到 Ozon）').waitFor();
  assert.equal(
    await page.getByLabel('英语标题（本地备用，不提交到 Ozon）').inputValue(),
    'Storage box',
  );
  await page.locator('.el-message').last().waitFor({ state: 'hidden' });
  await page.screenshot({ path: path.join(ROOT, 'tmp', 'translation-editor.png'), fullPage: true });
  await page.getByRole('button', { name: '保存草稿', exact: true }).click();
  await page.getByText('草稿已保存', { exact: true }).waitFor();
  draft = app.service.draft(draft.id);
  assert.equal(draft.localizedContent.english.title, 'Storage box');
  assert.equal(draft.title, 'Коробка для хранения');
  assert.equal(draft.categoryId, 0);
  assert.equal(draft.typeId, 0);
  assert.deepEqual(draft.attributes, [{ id: 85, values: [{ value: 'Нет бренда' }] }]);
  assert.deepEqual(draft.variants[0].attributes, [
    { id: 9163, values: [{ dictionary_value_id: 1, value: 'test-only' }] },
  ]);
  await page.getByRole('tab', { name: '规格与定价', exact: true }).click();
  await page.getByRole('button', { name: '单独设置', exact: true }).first().click();
  await page.getByLabel('此规格俄语标题（留空沿用共用标题）').fill('Коробка');
  assert.equal(
    await page
      .getByRole('dialog', { name: '单个规格的商品信息', exact: true })
      .locator('.el-form-item')
      .count(),
    2,
  );
  await page.getByRole('button', { name: '完成，返回草稿', exact: true }).click();
  await page.getByRole('button', { name: '保存草稿', exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('.editor-footer .is-loading'));
  assert.deepEqual(
    app.service.draft(draft.id).variants[0].attributes,
    draft.variants[0].attributes,
  );
  assert.deepEqual(metadataRequests, []);
  let includePriceIssue = true;
  await page.route('**/api/drafts/*/validate', async (route) => {
    const response = await route.fetch();
    const result = await response.json();
    result.valid = false;
    result.requiredAttributes = [];
    result.issues = [
      { field: 'categoryId', message: '请选择有效的 Ozon 末级类目和商品类型' },
      ...Array.from({ length: 210 }, (_, i) => ({
        field: 'attributes',
        message: `TEST-${i} 缺少必填属性：服装和鞋类品牌（31）`,
      })),
      ...(includePriceIssue ? [{ field: 'variants', message: 'SKU TEST 售价必须大于 0' }] : []),
    ];
    await route.fulfill({ response, json: result });
  });
  await page.getByRole('button', { name: '保存、校验并演练', exact: true }).click();
  await page.locator('#pane-check .el-alert').waitFor();
  assert.equal(await page.locator('#pane-check .issue-list li').count(), 3);
  await page.getByText('尚未提交发布：还有 3 项需要处理', { exact: true }).waitFor();
  assert.equal(await page.locator('#pane-check .issue-list').getByText(/缺少必填属性/).count(), 1);
  includePriceIssue = false;
  await page.getByRole('button', { name: '保存、校验并演练', exact: true }).click();
  await page.getByText('尚未提交发布：还有 2 项需要处理', { exact: true }).waitFor();
  assert.equal(await page.locator('#pane-check .issue-list li').count(), 2);
  assert.equal(await page.getByRole('dialog', { name: '确认本地发布演练' }).count(), 0);
  assert.equal(app.service.jobs().length, 0);
  assert.equal(JSON.stringify(toOzonItems(draft)).includes('Storage box'), false);
  assert.equal(JSON.stringify(toOzonItems(draft)).includes('用于存放物品'), false);
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  await page.getByRole('button', { name: '商品资料库', exact: true }).click();
  await page.getByRole('button', { name: '删除', exact: true }).click();
  await page.getByRole('button', { name: '移入回收站', exact: true }).click();
  await page.getByText('商品已移入回收站', { exact: true }).waitFor();
  assert.equal(app.service.products().length, 0);
  await page.getByText('回收站', { exact: true }).click();
  await page.getByRole('button', { name: '恢复', exact: true }).click();
  await page.getByText('商品已恢复', { exact: true }).waitFor();
  assert.equal(app.service.products().length, 1);
  assert.equal(app.service.draft(draft.id).localizedContent.english.title, 'Storage box');
  assert.deepEqual(errors, []);
  assert.deepEqual(
    calls.map((c) => c.target),
    ['ru', 'zh-CHS', 'en', 'zh-CHS'],
  );
  console.log(
    'PASS: RU/EN + Chinese backtranslation, category controls removed without automatic assignment/data loss, payload exclusion, delete/restore. No external requests.',
  );
} finally {
  await browser?.close();
  await app.close();
}
