import { mkdtempSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createApp } from '../apps/server/main.mjs';
import { ROOT } from '../apps/server/database.mjs';
import { extract1688 } from '../apps/extension/lib/extract1688.ts';
const { chromium } =
  await import('playwright');
mkdirSync(path.join(ROOT, 'tmp'), { recursive: true });
const root = mkdtempSync(path.join(ROOT, 'tmp', 'browser-'));
const port = 4797;
const app = await createApp({ root, port });
await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
let browser;
try {
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (message) => {
    if (/Failed to resolve (component|directive)/.test(message.text())) errors.push(message.text());
  });
  await page.goto(`http://127.0.0.1:${port}`);
  await page.getByRole('heading', { name: '每一件好货，从这里出发.' }).waitFor();
  await page.screenshot({ path: path.join(ROOT, 'tmp', 'dashboard-empty.png'), fullPage: true });
  await page.getByRole('button', { name: '载入示例，体验流程' }).click();
  await page.getByRole('button', { name: '更新示例资料' }).waitFor();
  await page.getByRole('button', { name: '平台草稿', exact: false }).first().click();
  await page.getByRole('button', { name: '编辑与校验' }).click();
  const titleInput = page.getByLabel('俄语标题', { exact: true });
  const originalTitle = await titleInput.inputValue();
  const unsavedTitle = `${originalTitle} — тест`;
  await titleInput.fill(unsavedTitle);
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  const leaveEditor = page.getByRole('dialog', { name: '离开编辑' });
  await leaveEditor.waitFor();
  assert.ok(await leaveEditor.locator('.el-message-box').evaluate((box) => {
    const style = getComputedStyle(box);
    return parseFloat(style.width) >= 300 && style.backgroundColor !== 'rgba(0, 0, 0, 0)';
  }), 'confirmation dialog stylesheet is loaded');
  await leaveEditor.getByRole('button', { name: '继续编辑' }).click();
  await leaveEditor.waitFor({ state: 'hidden' });
  assert.equal(await titleInput.inputValue(), unsavedTitle);
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  await leaveEditor.getByRole('button', { name: '放弃修改' }).click();
  await leaveEditor.waitFor({ state: 'hidden' });
  assert.equal(app.service.drafts()[0].title, originalTitle);
  await page.getByRole('button', { name: '编辑与校验' }).click();
  assert.equal(await titleInput.inputValue(), originalTitle);
  await page.getByRole('tab', {name:'发布检查',exact:true}).click();
  const reviewed=page.getByText('我已核对来源信息、全部规格、采购价与图片使用权',{exact:true});
  await reviewed.click();
  await page.getByRole('button', { name: '保存、校验并演练' }).click();
  await page.getByText('请核对来源商品、规格完整性和图片使用权',{exact:true}).waitFor();
  await reviewed.click();
  await page.getByText('请核对来源商品、规格完整性和图片使用权',{exact:true}).waitFor({state:'hidden'});
  await page.getByRole('button', { name: '保存、校验并演练' }).click();
  await page.getByRole('heading', { name: '发布任务', exact: true }).waitFor();
  assert.equal(await page.getByRole('dialog', { name: '确认本地发布演练' }).count(), 0);
  await page.getByRole('button', { name: '发布任务', exact: true }).click();
  await page.getByRole('cell', { name: '演练完成', exact: true }).waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: '确认库存', exact: true }).click();
  const stocks = page.getByRole('dialog', { name: '确认库存演练' });
  await stocks.getByText('选择这家店铺的仓库', { exact: true }).click();
  await page.getByRole('option', { name: '演示仓库' }).click();
  assert.equal(await stocks.getByRole('button', { name: '开始库存演练' }).isEnabled(), false);
  await stocks.getByText('我已核对店铺、仓库及全部 SKU 的库存数量', { exact: true }).click();
  await stocks.getByRole('button', { name: '开始库存演练' }).click();
  await stocks.waitFor({ state: 'hidden' });
  await page.getByRole('cell', { name: /库存演练完成/ }).waitFor();
  await page.getByRole('button', { name: '详情', exact: true }).click();
  await page.getByRole('heading', { name: '提交时的商品快照' }).waitFor();
  await page.getByRole('button', { name: '关闭此对话框' }).click();
  // Inject ambiguous outcomes only into this isolated fixture, then exercise the real UI/API.
  const task = app.service.jobs()[0];
  app.service.updateJob(task.id, 'uncertain', {
    message: 'Browser fixture: interrupted submission',
  });
  await page.getByRole('button', { name: '刷新列表', exact: true }).click();
  await page.getByRole('button', { name: '记录核对结果', exact: true }).click();
  const reconcile = page.getByRole('dialog', { name: '记录人工核对结果' });
  assert.equal(await reconcile.getByRole('button', { name: '保存核对记录' }).isEnabled(), false);
  await reconcile.getByText('全部 SKU 已导入', { exact: true }).click();
  await reconcile.getByRole('textbox').fill('本地浏览器验收：已逐项检查全部规格，确认已导入。');
  await reconcile.getByText('我已在平台核对全部 SKU，并确认上述结论', { exact: true }).click();
  await reconcile.getByRole('button', { name: '保存核对记录' }).click();
  await reconcile.waitFor({ state: 'hidden' });
  await page.getByRole('cell', { name: '人工核实已导入', exact: true }).waitFor();
  assert.equal(app.service.jobs()[0].result.reconciliations.length, 1);
  app.service.updateJob(task.id, 'verified', {
    ...app.service.jobs()[0].result,
    inventory: { status: 'uncertain', warehouseId: 1, warehouseName: '演示仓库' },
  });
  await page.getByRole('button', { name: '刷新列表', exact: true }).click();
  await page.getByRole('button', { name: '记录核对结果', exact: true }).click();
  await reconcile.getByText('确认本次库存操作完全未生效', { exact: true }).click();
  await reconcile
    .getByRole('textbox')
    .fill('本地浏览器验收：已检查仓库和所有规格，确认库存操作未生效。');
  await reconcile.getByText('我已在平台核对全部 SKU，并确认上述结论', { exact: true }).click();
  await page.screenshot({ path: path.join(ROOT, 'tmp', 'reconciliation.png'), fullPage: true });
  await reconcile.getByRole('button', { name: '保存核对记录' }).click();
  await reconcile.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: '确认库存', exact: true }).waitFor();
  assert.equal(app.service.jobs()[0].result.reconciliations.length, 2);
  await page.getByRole('button', { name: '商品资料库', exact: true }).click();
  await page.getByRole('button', { name: '添加商品', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '添加来源商品' });
  await dialog.getByLabel('商品标题').fill('浏览器验收商品');
  await dialog.getByRole('button', { name: '保存到资料库' }).click();
  await page.getByRole('button', { name: '浏览器验收商品', exact: true }).waitFor();
  await page.getByRole('button', { name: '店铺管理', exact: true }).click();
  await page.getByRole('button', { name: '测试连接' }).click();
  await page.getByRole('button', { name: '查看仓库' }).click();
  await page.getByText('演示仓库', { exact: true }).waitFor();
  await page.getByRole('button', { name: '关闭此对话框' }).click();
  await page.getByRole('button', { name: '设置与维护', exact: true }).click();
  await page.getByRole('button', { name: '立即备份' }).click();
  await page.getByText(/已保存：/).waitFor();
  await page.getByRole('button', { name: '工作台', exact: true }).click();
  await page.locator('.el-message').last().waitFor({ state: 'hidden' });
  await page.screenshot({ path: path.join(ROOT, 'tmp', 'dashboard-demo.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(ROOT, 'tmp', 'dashboard-mobile.png'), fullPage: true });
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2),
    'mobile horizontal overflow',
  );
  // Test collector against a controlled local page fixture, never a real supplier account.
  await page.setContent(
    '<h1>收纳盒测试</h1><script type="application/ld+json">{"@type":"Product","name":"Fixture box","image":["https://example.com/box.jpg"],"offers":[{"sku":"A","name":"white","price":"12.5"},{"sku":"B","name":"green","price":"15"}]}</script>',
  );
  const captured = await page.evaluate(extract1688);
  assert.equal(captured.title, 'Fixture box');
  assert.equal(captured.variants.length, 2);
  assert.equal(captured.variants[1].cost, 15);
  await page.setContent('<h1>无结构化数据商品</h1>');
  const fallback = await page.evaluate(extract1688);
  assert.equal(fallback.variants.length, 1);
  assert.ok(fallback.warnings.length);
  assert.deepEqual(errors, []);
  console.log(
    'PASS: dashboard, demo import, unsaved-edit confirmation, validate-and-publish demo flow, inventory confirmation, task completion, product input, stores, backup, mobile layout, collector fixtures.',
  );
  console.log(`Screenshots: ${path.join(ROOT, 'tmp')}`);
} finally {
  await browser?.close();
  await app.close();
}
