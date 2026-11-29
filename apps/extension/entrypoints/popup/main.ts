import { browser } from 'wxt/browser';
import { extract1688 } from '../../lib/extract1688';
import './style.css';
import {workspaceAddress} from '../../lib/workspace-address';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const field = (id: string) => $<HTMLInputElement>(id);
const status = (text: string) => {
  $('status').textContent = text;
};
let product: any = null;
const config = await browser.storage.local.get(['server', 'token']);
async function showAgentStatus() {
  const c = await browser.storage.local.get(['automationEnabled', 'automationStatus']);
  $('agent-status').textContent = `${c.automationEnabled ? '已启用' : '已停用'} · ${c.automationStatus || '等待连接'}`;
}
void showAgentStatus();
browser.storage.onChanged.addListener(() => void showAgentStatus());
$('enable-agent').addEventListener('click', async () => {
  try {
    const granted = await browser.permissions.request({origins: ['https://*.1688.com/*']});
    if (!granted) throw new Error('需要 1688 站点权限才能自动搜索和采集');
    const c = await browser.storage.local.get('token');
    if (!c.token) throw new Error('请先保存连接设置和配对码');
    await browser.storage.local.set({automationEnabled: true});
    await browser.runtime.sendMessage({type: 'shelf-agent-poll'});
    await showAgentStatus();
  } catch (e) { $('agent-status').textContent = (e as Error).message; }
});
$('disable-agent').addEventListener('click', async () => {
  await browser.storage.local.set({automationEnabled: false, automationStatus: '已停用；进行中的读取将停止，工作台任务可稍后恢复'});
});
$('open-agent-tab').addEventListener('click', async () => {
  try {
    const c = await browser.storage.local.get('automationTabId');
    if (!c.automationTabId) throw new Error('尚无任务标签页');
    await browser.tabs.update(Number(c.automationTabId), {active: true});
  } catch { $('agent-status').textContent = '最近任务页已关闭，请在工作台恢复任务'; }
});
field('server').value = String(config.server || 'http://127.0.0.1:4780');
field('token').value = String(config.token || '');
$('save').addEventListener('click', async () => {
  try {
    const u = workspaceAddress(field('server').value);
    const token = field('token').value.trim();
    if (!token) throw new Error('请填写当前工作台的扩展配对码');
    const response = await fetch(`${u.origin}/api/pairing/check`, {
      method: 'POST', headers: {'X-Pairing-Token': token}, signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(response.status === 401 ? '配对码不匹配，请从当前工作台重新复制' : `工作台配对检查失败（HTTP ${response.status}），请确认工作台与扩展已同步更新`);
    if ((await response.json()).ok !== true) throw new Error('工作台未确认配对，请检查地址');
    await browser.storage.local.set({ server: u.origin, token });
    status('已连接本机工作台，配对码已验证并保存');
  } catch (e) {
    status(e instanceof TypeError || (e as Error).name === 'TimeoutError'
      ? '无法连接本机工作台，请确认工作台已启动且地址、端口正确' : (e as Error).message);
  }
});
$('capture').addEventListener('click', async () => {
  const button = $<HTMLButtonElement>('capture');
  button.disabled = true;
  product = null;
  $('review').hidden = true;
  field('confirmed').checked = false;
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !/^https:\/\/detail\.1688\.com\/offer\/\d+\.html/.test(tab.url || ''))
      throw new Error('请先打开 1688 商品详情页（detail.1688.com/offer/…）');
    const [result] = await browser.scripting.executeScript({
      target: { tabId: tab.id },
      func: extract1688,
    });
    if (!result?.result?.title) throw new Error('没有读到商品标题，请等待加载后重试');
    product = result.result;
    field('title').value = product.title;
    field('images').value = product.images.join('\n');
    field('variants').value = JSON.stringify(product.variants, null, 2);
    field('description').value = product.description || '';
    $('capture-summary').textContent = `${product.variants.length} 个规格 · ${product.images.length} 张商品图 · ${product.detailImages?.length || 0} 张详情图 · ${product.sourceAttributes?.length || 0} 项属性` +
      (product.packaging ? `\n包装：${product.packaging.length} × ${product.packaging.width} × ${product.packaging.height} mm，${product.packaging.weight} g` : '\n包装数据未读取，请在草稿中补齐。');
    $('capture-warnings').textContent = (product.warnings || []).join('\n');
    $('review').hidden = false;
    const incomplete = product.variants.some((v: any) => /待核对|未读取/.test(v.name) || !(v.cost > 0));
    status(incomplete ? '采集不完整：规格或采购价未读取，请补齐后发送。' :
      `已读取 ${product.images.length} 张图片、${product.variants.length} 个规格。请核对后发送。`);
  } catch (e) {
    status((e as Error).message);
  } finally {
    button.disabled = false;
  }
});
$('send').addEventListener('click', async () => {
  if (!product || !field('confirmed').checked) {
    status('请先核对并勾选确认');
    return;
  }
  const button = $<HTMLButtonElement>('send');
  button.disabled = true;
  try {
    if (!field('token').value.trim()) throw new Error('请先从当前工作台的「设置与维护」复制配对码，填入扩展的「连接设置」。');
    const variants = JSON.parse(field('variants').value);
    if (!Array.isArray(variants) || !variants.length || variants.some((v: any) =>
      !v.sku || !v.name || /待核对|未读取/.test(v.name) || !Number.isFinite(Number(v.cost)) || Number(v.cost) <= 0))
      throw new Error('规格信息未完整读取，请补齐真实规格名称、SKU 和采购价后发送');
    const u = workspaceAddress(field('server').value);
    const response = await fetch(`${u.origin}/api/collect`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Pairing-Token': field('token').value.trim(),
      },
      body: JSON.stringify({
        ...product,
        title: field('title').value,
        description: field('description').value,
        images: field('images')
          .value.split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        variants,
      }),
      signal: AbortSignal.timeout(15000),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '采集发送失败');
    status(data.updated ? '该商品已更新到资料库' : '已保存到资料库，可回到网站生成草稿');
  } catch (e) {
    status(`发送失败：${(e as Error).message}`);
  } finally {
    button.disabled = false;
  }
});
