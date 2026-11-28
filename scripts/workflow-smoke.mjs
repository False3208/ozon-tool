import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, cpSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {createApp} from '../apps/server/main.mjs';
import {ROOT} from '../apps/server/database.mjs';
import {commandUrl} from '../apps/extension/lib/automation.ts';
const {chromium} = await import('playwright');
mkdirSync(path.join(ROOT, 'tmp'), {recursive: true});
const root = mkdtempSync(path.join(ROOT, 'tmp', 'workflow-browser-'));
const port = 4805;
const app = await createApp({root, port, workspaceOptions: {translationFetch: async (_url, options) => {
  const input = JSON.parse(JSON.parse(options.body).messages[1].content);
  return {ok: true, json: async () => ({choices: [{finish_reason: 'stop', message: {content: JSON.stringify({texts: input.texts.map((_, i) => i ? 'Органайзер для хранения вещей' : 'Органайзер')})}}]})};
}}});
await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
app.service.seedDemo();
app.service.setSetting('translationProvider:custom', {baseUrl: 'http://127.0.0.1:11434/v1', model: 'local-fixture'});
const extensionDir = path.join(root, 'extension');
cpSync(path.join(ROOT, 'apps/extension/.output/chrome-mv3'), extensionDir, {recursive: true});
const manifestPath = path.join(extensionDir, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
// Only the isolated test copy pregrants site permission, avoiding a native permission prompt.
manifest.host_permissions.push('https://*.1688.com/*');
delete manifest.optional_host_permissions;
writeFileSync(manifestPath, JSON.stringify(manifest));
let browser;
const requests = [];
try {
  browser = await chromium.launchPersistentContext(path.join(root, 'browser-profile'), {
    headless: true, channel: 'chromium', viewport: {width: 1440, height: 1000},
    args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`, '--no-proxy-server', '--host-resolver-rules=MAP * 127.0.0.1, EXCLUDE localhost'],
  });
  const errors = [];
  browser.on('page', (page) => {
    page.on('pageerror', (e) => errors.push(e.message));
    let replayed = false;
    page.on('domcontentloaded', async () => {
      // Extension-created tabs can navigate before Playwright attaches interception.
      // DNS is loopback-only; replay that first navigation once after attachment.
      if (!replayed && page.url().startsWith('chrome-error:')) {
        replayed = true;
        const worker = browser.serviceWorkers()[0];
        const c = await worker.evaluate(() => chrome.storage.local.get('automationCommand'));
        if (c.automationCommand) await page.goto(commandUrl(c.automationCommand)).catch(() => {});
      }
    });
  });
  await browser.route('https://**/*', async (route) => {
    const url = route.request().url();
    requests.push(url);
    if (url.startsWith('https://s.1688.com/selloffer/')) return route.fulfill({contentType: 'text/html; charset=utf-8', body: '<title>收纳盒搜索 - 1688</title><a href="https://detail.1688.com/offer/123456.html">桌面收纳盒</a>'});
    if (url === 'https://detail.1688.com/offer/123456.html') return route.fulfill({contentType: 'text/html; charset=utf-8', body: '<title>桌面收纳盒 - 1688</title><script type="application/ld+json">{"@type":"Product","name":"桌面收纳盒","description":"桌面整理用品","image":["https://example.com/box.jpg"],"offers":[{"sku":"WHITE","name":"白色","price":"12.5"},{"sku":"BLUE","name":"蓝色","price":"14"}]}</script>'});
    if (url === 'https://example.com/box.jpg') return route.fulfill({contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jfXkAAAAASUVORK5CYII=', 'base64')});
    return route.abort(); // No request reaches a merchant or model service.
  });
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  const extensionId = new URL(worker.url()).host;
  const popup = await browser.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.getByText('连接设置', {exact: true}).click();
  await popup.locator('#server').fill(`http://127.0.0.1:${port}`);
  await popup.locator('#token').fill(app.service.setting('pairingToken'));
  await popup.locator('#save').click();
  await popup.getByText('Agent2 自动任务', {exact: true}).click();
  await popup.locator('#enable-agent').click();
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${port}/#workflows`);
  await page.getByRole('heading', {name: 'Agent 工作流'}).waitFor();
  await page.getByRole('button', {name: '新建工作流'}).click();
  const create = page.getByRole('dialog', {name: '新建商品工作流'});
  await create.getByLabel('工作流名称').fill('收纳选品浏览器验收');
  await create.getByLabel('选品需求').fill('桌面收纳盒，比较白色和蓝色规格');
  await create.getByLabel('1688 搜索关键词').fill('桌面 收纳盒');
  await create.getByText('选择店铺', {exact: true}).click();
  await page.getByRole('option', {name: /演示店铺/}).click();
  await create.getByRole('button', {name: '建立并启动'}).click();
  await create.waitFor({state: 'hidden'});
  const waitFor = async (predicate, message, timeout = 45000) => {
    const until = Date.now() + timeout;
    while (Date.now() < until) {
      if (predicate()) return;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(message);
  };
  await waitFor(() => app.workflows.list()[0]?.status === 'sourcing', 'search queued');
  await popup.evaluate(() => chrome.runtime.sendMessage({type: 'shelf-agent-poll'}));
  await waitFor(() => app.workflows.list()[0]?.candidates.length > 0, 'real extension search produced candidate');
  await new Promise((r) => setTimeout(r, 300));
  await popup.evaluate(() => chrome.runtime.sendMessage({type: 'shelf-agent-poll'}));
  await waitFor(() => app.workflows.list()[0]?.status === 'awaiting_source_review', 'real extension captured source');
  assert.equal(app.workflows.list()[0].candidates[0].sourceSnapshot.variants.length, 2);
  await page.getByRole('button', {name: '选择此货源'}).click();
  await page.locator('.wf-sku-list input[type="checkbox"]').first().check();
  const initial = page.getByRole('button', {name: '初审通过，准备草稿'});
  assert.equal(await initial.isEnabled(), false);
  await page.getByText('我已核对货源、采购价及所选规格，允许生成草稿', {exact: true}).click();
  await initial.click();
  await waitFor(() => app.workflows.list()[0]?.status === 'awaiting_final_review', 'local model preparation completed');
  const workflow = app.workflows.list()[0];
  let draft = app.service.draft(workflow.draftId);
  assert.equal(draft.variants.length, 1);
  assert.equal(draft.variants[0].stock, 999);
  // Fill known fixture facts; editing, versioning and publish approval are then exercised in the actual UI.
  draft = app.service.saveDraft(draft.id, {...draft, categoryId: 100, typeId: 101, weight: 100, depth: 200, width: 100, height: 50, attributes: [{id: 85, values: [{value: 'Нет бренда'}]}], variants: draft.variants.map((v) => ({...v, price: 100, stock: 2}))});
  await page.reload();
  await page.getByRole('button', {name: /收纳选品浏览器验收/}).click();
  await page.getByRole('button', {name: '编辑草稿', exact: true}).click();
  await page.getByLabel('俄语标题', {exact: true}).fill('Органайзер для рабочего стола');
  await page.getByRole('button', {name: '保存并校验', exact: true}).click();
  await page.getByText('校验通过，请返回工作流完成第二次审核', {exact: true}).waitFor();
  assert.equal(await page.getByRole('dialog', {name: '确认本地发布演练'}).count(), 0);
  await page.getByRole('button', {name: '关闭', exact: true}).click();
  const publish = page.getByRole('button', {name: '复审通过，开始演练'});
  assert.equal(await publish.isEnabled(), false);
  await page.getByText('我已逐张核对最终图片及图片中的文字', {exact: true}).click();
  assert.equal(await publish.isEnabled(), false);
  await page.getByText('我已核对店铺、俄语文案、类目、销售 SKU、价格和计划库存', {exact: true}).click();
  await publish.click();
  await waitFor(() => app.workflows.list()[0]?.status === 'completed', 'demo publication observed');
  const published = app.service.jobs().find((j) => j.id === app.workflows.list()[0].jobId);
  assert.equal(published.status, 'simulated');
  assert.equal(published.snapshot.variants[0].sourceSku, 'WHITE');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', {name: '导出采购 Excel'}).click()]);
  await download.saveAs(path.join(root, '采购对应表.xlsx'));
  assert.equal(readFileSync(path.join(root, '采购对应表.xlsx')).subarray(0, 4).toString('hex'), '504b0304');
  await page.getByRole('button', {name: '刷新', exact: true}).click();
  await page.getByRole('button', {name: '刷新数据', exact: true}).click();
  await page.getByText('商品卡处理完成', {exact: true}).first().waitFor();
  await page.getByText('校验通过，请返回工作流完成第二次审核', {exact: true}).waitFor({state: 'hidden'});
  await page.screenshot({path: path.join(root, 'workflow-desktop.png'), fullPage: true});
  await page.setViewportSize({width: 390, height: 844});
  await page.screenshot({path: path.join(root, 'workflow-mobile.png'), fullPage: true});
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'mobile has no horizontal overflow');
  assert.deepEqual(errors, []);
  console.log(`PASS: real built extension search/capture on intercepted local fixtures, two UI reviews, local model fixture, SKU mapping, guarded demo publish, XLSX and responsive layout.\nArtifacts: ${root}`);
} catch (error) {
  console.error('Workflow smoke diagnostics:', app.workflows.list().map((w) => ({status: w.status, blocker: w.blocker, history: w.history})));
  console.error('Intercepted fixture requests:', requests);
  if (browser) {
    console.error('Pages:', browser.pages().map((p) => p.url()));
    for (const worker of browser.serviceWorkers()) console.error('Extension:', await worker.evaluate(() => chrome.storage.local.get(['automationEnabled', 'automationStatus'])).catch(() => ({})));
  }
  throw error;
} finally {if (browser) await browser.close(); await app.close();}
