import { mkdtempSync, readFileSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createApp } from '../apps/server/main.mjs';
import { ROOT } from '../apps/server/database.mjs';
import { solvePrice, cnyToRubCeil, calculate } from '../packages/pricing-workbench/lib/pricing.ts';
const { chromium } =
  await import('playwright');
const root = mkdtempSync(path.join(ROOT, 'tmp', 'full-pricing-'));
const app = await createApp({ root, port: 4796 });
await new Promise((resolve) => app.server.listen(4796, '127.0.0.1', resolve));
let browser, page;
try {
  app.service.seedDemo();
  const seed = app.service.drafts()[0];
  const initial = app.service.saveDraft(seed.id, {
    ...seed,
    sourceTitle: '测试三星游戏鼠标',
    weight: 300,
    depth: 180,
    width: 120,
    height: 60,
    variants: [
      { ...seed.variants[0], sku: 'PR-A', cost: 199, price: 800, stock: 12 },
      { ...seed.variants[0], sku: 'PR-B', cost: 96, price: 600, stock: 34, barcode: '123456' },
      { ...seed.variants[0], sku: 'PR-C', cost: 199, price: 850, stock: 0 },
    ],
  });
  browser = await chromium.launch({ headless: true });
  page = await browser.newPage({ viewport: { width: 1500, height: 1050 } });
  const errors = [],
    external = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https?:\/\//, (route) => {
    if (new URL(route.request().url()).hostname === '127.0.0.1') return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  await page.goto('http://127.0.0.1:4796/#pricing');
  await page.getByRole('heading', { name: '定价工作台', exact: true }).waitFor();
  await page.getByLabel('选择要定价的平台草稿').click();
  await page.getByRole('option', { name: /测试三星游戏鼠标/ }).click();
  let calculator = page.frameLocator('iframe[title="完整定价器"]');
  await calculator.getByRole('heading', { name: /已连接平台草稿：测试三星游戏鼠标/ }).waitFor();
  assert.equal(await calculator.getByLabel('实际采购价', { exact: true }).inputValue(), '199');
  assert.equal(await calculator.getByLabel('包装后实重', { exact: true }).inputValue(), '0.3');
  assert.equal(await calculator.getByLabel('包装长', { exact: true }).inputValue(), '18');
  await calculator.locator('.category-current').getByText('已选目录条目').waitFor();
  assert.equal(
    await calculator.getByRole('button', { name: '应用识别类目', exact: true }).count(),
    0,
  );
  assert.equal(
    await calculator.getByRole('button', { name: '使用目标标价', exact: true }).count(),
    0,
  );
  await calculator.getByLabel('搜索并更换佣金类目').fill('鼠标垫');
  await calculator
    .getByRole('button', { name: /选择 鼠标垫 All/ })
    .first()
    .click();
  await calculator.getByLabel('目标经营利润率', { exact: true }).fill('16');
  assert.match(await calculator.locator('.category-current').innerText(), /鼠标垫/);
  await calculator.getByLabel('输入商品识别类目').fill('未知商品型号 QW123');
  await calculator.locator('.category-current').getByText('佣金待确认', { exact: true }).waitFor();
  await page.getByText(/未更新售价：请在定价器选择准确商品类型/).waitFor();
  await calculator.getByLabel('输入商品识别类目').fill('测试三星游戏鼠标');
  await calculator.locator('.category-current').getByText('已选目录条目').waitFor();
  assert.match(await calculator.locator('.category-current').innerText(), /游戏鼠标/);
  assert.equal(await calculator.getByLabel('每件进口税费', { exact: true }).inputValue(), '0');
  assert.equal(await calculator.getByLabel('每件中国税费', { exact: true }).inputValue(), '0');
  await page.getByRole('button', { name: '保存计算售价到平台草稿', exact: true }).waitFor();
  await calculator.getByLabel('目标经营利润率', { exact: true }).fill('20');
  await page
    .getByRole('button', { name: '保存计算售价到平台草稿', exact: true })
    .waitFor({ state: 'hidden' });
  await calculator
    .getByText('已按目标利润率自动填写上架标价，可直接手动修改。', { exact: true })
    .waitFor();
  const autoPrice = Number(await calculator.getByLabel('上架标价', { exact: true }).inputValue());
  assert.ok(autoPrice > 0);
  await calculator.getByLabel('上架标价', { exact: true }).fill('9999');
  await calculator.getByText(/当前使用手动标价/).waitFor();
  assert.equal(await calculator.getByLabel('上架标价', { exact: true }).inputValue(), '9999');
  await page.getByRole('button', { name: '保存计算售价到平台草稿', exact: true }).click();
  await page.getByText('售价已保存到平台草稿', { exact: true }).waitFor();
  const saved = app.service.draft(initial.id);
  assert.equal(saved.revision, initial.revision + 1);
  assert.equal(saved.pricingConfig.product.commissionStatus, 'catalog');
  assert.equal(saved.pricingConfig.product.target, 20);
  for (let i = 0; i < saved.variants.length; i++) {
    const config = { ...saved.pricingConfig.product, purchase: initial.variants[i].cost };
    const expected = cnyToRubCeil(solvePrice(config, config.target), config.fx);
    assert.equal(saved.variants[i].price, expected);
    assert.ok(calculate({ ...config, currency: 'RUB', price: expected }).margin >= 20);
    assert.equal(saved.variants[i].stock, initial.variants[i].stock);
  }
  assert.deepEqual(saved.attributes, initial.attributes);
  calculator = page.frameLocator('iframe[title="完整定价器"]');
  await calculator.getByRole('heading', { name: /已连接平台草稿/ }).waitFor();
  assert.equal(await calculator.getByLabel('目标经营利润率', { exact: true }).inputValue(), '20');
  await page.getByRole('button', { name: '保存计算售价到平台草稿', exact: true }).waitFor();
  const concurrent = app.service.saveDraft(initial.id, {
    ...saved,
    title: saved.title + ' updated',
  });
  await page.getByRole('button', { name: '保存计算售价到平台草稿', exact: true }).click();
  await page
    .getByText('此草稿已在另一个页面更新，请重新打开，避免覆盖。', { exact: true })
    .waitFor();
  assert.deepEqual(app.service.draft(initial.id), concurrent);
  const emptyPrices = app.service.saveDraft(initial.id, {
    ...concurrent,
    pricingConfig: {...concurrent.pricingConfig, product: {...concurrent.pricingConfig.product, importTax:null, chinaTax:null}},
    variants: concurrent.variants.map(v=>({...v,price:0})),
  });
  await page.getByRole('button', { name: '刷新数据', exact: true }).click();
  await page.getByRole('button', { name: '平台草稿', exact: true }).click();
  await page.getByRole('button', { name: concurrent.title, exact: true }).waitFor();
  await page.getByRole('button', { name: '编辑与校验' }).click();
  await page.getByRole('tab', { name: '规格与定价' }).click();
  calculator = page.frameLocator('iframe[title="完整定价器"]');
  await calculator.getByRole('heading', { name: /已连接平台草稿/ }).waitFor();
  await page.getByText('已自动填写各规格售价。', {exact:true}).waitFor();
  const initialPrices = await page.locator('.el-drawer .el-table').first().locator('.el-table__body-wrapper tbody tr').evaluateAll(rows => rows.map(row=>Number(row.querySelectorAll('.el-input-number input')[1]?.value)));
  assert.equal(initialPrices.length,3);
  assert.ok(initialPrices.every(v=>v>0),'all zero prices auto-filled without entering taxes or clicking apply');
  assert.equal(await page.getByRole('button', { name: '将当前草稿重新带入定价器' }).count(), 0);
  await calculator.getByLabel('目标经营利润率', { exact: true }).fill('25');
  await page.getByText('已自动填写各规格售价。', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: '填入当前草稿', exact: true }).count(), 0);
  assert.deepEqual(app.service.draft(initial.id), emptyPrices);
  const editor = page.locator('.el-drawer');
  const price = editor
    .locator('.el-table')
    .first()
    .locator('.el-table__body-wrapper tbody tr')
    .first()
    .locator('.el-input-number input')
    .nth(1);
  const expected25 = cnyToRubCeil(
    solvePrice({ ...saved.pricingConfig.product, target: 25 }, 25),
    saved.pricingConfig.product.fx,
  );
  assert.equal(Number(await price.inputValue()), expected25);
  // A draft cost edit is brought back automatically without resetting calculator fees.
  const cost = editor
    .locator('.el-table')
    .first()
    .locator('.el-table__body-wrapper tbody tr')
    .first()
    .locator('.el-input-number input')
    .nth(0);
  await cost.fill('220');
  await calculator.getByLabel('实际采购价', { exact: true }).waitFor();
  await page.waitForFunction(
    () =>
      Number(
        document.querySelector('.el-drawer .el-table__body-wrapper tbody tr .el-input-number input')
          ?.value,
      ) === 220,
  );
  const expected220 = cnyToRubCeil(
    solvePrice({ ...saved.pricingConfig.product, purchase: 220, target: 25 }, 25),
    saved.pricingConfig.product.fx,
  );
  await page.waitForFunction((expected) => {
    const inputs = document.querySelectorAll(
      '.el-drawer .el-table__body-wrapper tbody tr:first-child .el-input-number input',
    );
    return Number(inputs[1]?.value) === expected;
  }, expected220);
  await page.screenshot({
    path: path.join(ROOT, 'tmp/automatic-pricing-editor.png'),
    fullPage: true,
  });
  await price.fill('9999');
  await editor.getByRole('button', { name: '保存草稿', exact: true }).click();
  await page.getByText('草稿已保存', { exact: true }).waitFor();
  assert.equal(app.service.draft(initial.id).variants[0].price, 9999);
  assert.equal(app.service.draft(initial.id).pricingConfig.product.target, 25);
  assert.deepEqual(
    app.service.draft(initial.id).variants.map((v) => v.stock),
    [12, 34, 0],
  );
  assert.equal(app.service.jobs().length, 0);
  await editor.getByRole('button', { name: '关闭', exact: true }).click();
  await page.getByRole('button', { name: '编辑与校验' }).click();
  const reopenedCalculation = page.waitForResponse((r) => r.url().endsWith('/api/pricing/preview'));
  await page.getByRole('tab', { name: '规格与定价' }).click();
  await reopenedCalculation;
  await page.getByText('正在按各规格采购价计算…', { exact: true }).waitFor({ state: 'hidden' });
  assert.equal(Number(await price.inputValue()), 9999, 'saved manual SKU price survives reopening');
  await editor.getByRole('button', { name: '关闭', exact: true }).click();
  await page.getByRole('button', { name: '定价工作台', exact: true }).click();
  await page.getByLabel('选择要定价的平台草稿').click();
  await page.getByRole('option', { name: /测试三星游戏鼠标/ }).click();
  await page
    .frameLocator('iframe[title="完整定价器"]')
    .getByRole('heading', { name: /已连接平台草稿/ })
    .waitFor();
  // Element Plus pauses toast expiry while the pointer is over a message.
  await page.mouse.move(1450, 1000);
  await page.locator('.el-message').last().waitFor({ state: 'hidden' });
  await page.screenshot({ path: path.join(ROOT, 'tmp/full-pricing-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(ROOT, 'tmp/full-pricing-mobile.png'), fullPage: true });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  assert.deepEqual(external, [], 'no public site or real platform requests');
  console.log(
    'PASS: full original calculator, category catalogue, taxes, g/mm, SKU prices, persisted parameters, stale results, revision conflict, manual override, mobile; no real platform requests.',
  );
} catch (e) {
  if (page) {
    await page.screenshot({
      path: path.join(ROOT, 'tmp/full-pricing-failure.png'),
      fullPage: true,
    });
    console.log((await page.locator('body').innerText()).slice(-2200));
  }
  throw e;
} finally {
  await browser?.close();
  await app.close();
}
