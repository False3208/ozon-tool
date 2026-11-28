import { browser } from 'wxt/browser';
import {workspaceAddress} from '../lib/workspace-address';
import { commandUrl, extractSearch1688 } from '../lib/automation';
import { extract1688 } from '../lib/extract1688';

type Command = {id: string; workflowId: string; leaseToken: string; kind: string; payload: {keywords?: string; url?: string; limit?: number}};
const permissions = {origins: ['https://*.1688.com/*']};

export default defineBackground(() => {
  let running = false;
  async function config() {
    const c = await browser.storage.local.get(['server', 'token', 'automationEnabled']);
    const url = workspaceAddress(String(c.server || 'http://127.0.0.1:4780'));
    if(url.protocol==='https:'&&!await browser.permissions.contains({origins:[`${url.origin}/*`]}))throw new Error('请在扩展中重新授权工作台网址');
    if (!c.token) throw new Error('请先填写配对码');
    return {server: url.origin, token: String(c.token), automationEnabled: c.automationEnabled === true};
  }
  async function call(path: string, input: unknown) {
    const c = await config();
    const response = await fetch(`${c.server}/api/agent-bridge/${path}`, {
      method: 'POST', headers: {'Content-Type': 'application/json', 'X-Pairing-Token': String(c.token)},
      body: JSON.stringify(input), signal: AbortSignal.timeout(15000),
    });
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error || '工作台请求失败'), {status: response.status});
    return data;
  }
  async function status(text: string) { await browser.storage.local.set({automationStatus: text}); }
  async function submitPending() {
    const {automationResult} = await browser.storage.local.get('automationResult');
    if (!automationResult) return;
    try {
      await call('complete', automationResult);
    } catch (e) {
      const code = Number((e as {status?: number}).status);
      if (code === 400 && !(automationResult as any).error) {
        const previous = automationResult as {id: string; leaseToken: string};
        const failure = {id: previous.id, leaseToken: previous.leaseToken, error: {code: 'INVALID_CAPTURE', message: '采集结果未通过工作台校验，请检查商品完整性后恢复'}};
        await browser.storage.local.set({automationResult: failure});
        await call('complete', failure);
        await status(failure.error.message);
      } else {
        if (![404, 409].includes(code)) throw e;
        await status('旧任务已失效，请查看工作流状态');
      }
    }
    await browser.storage.local.remove(['automationResult', 'automationCommand']);
  }
  async function execute(command: Command) {
    const url = commandUrl(command);
    await status(`正在${command.kind === 'search1688' ? '搜索货源' : '采集商品'}，登录或验证时请接管任务标签页`);
    const tab = await browser.tabs.create({url, active: false});
    if (!tab.id) throw new Error('无法打开任务标签页');
    await browser.storage.local.set({automationTabId: tab.id});
    let lastError = '页面加载超时，请检查任务标签页后恢复';
    for (let attempt = 0; attempt < 25; attempt++) {
      await new Promise((r) => setTimeout(r, 2000));
      if (!(await config()).automationEnabled) throw new Error('自动任务已停用，请到工作台恢复任务');
      const current = await browser.tabs.get(tab.id);
      if (current.status !== 'complete') continue;
      const currentUrl = current.url ? new URL(current.url) : null;
      if (!currentUrl || currentUrl.protocol !== 'https:' || !(currentUrl.hostname === '1688.com' || currentUrl.hostname.endsWith('.1688.com'))) {
        throw new Error('任务页面已跳转，请在任务标签页完成登录或验证后恢复');
      }
      try {
        if (command.kind === 'search1688') {
          const [result] = await browser.scripting.executeScript({target: {tabId: tab.id}, func: extractSearch1688, args: [command.payload.limit || 3]});
          if (result?.result?.candidates.length) return result.result;
          lastError = '搜索页未识别到商品，请检查登录、验证或搜索词后恢复';
        } else {
          const [result] = await browser.scripting.executeScript({target: {tabId: tab.id}, func: extract1688});
          const product = result?.result;
          if (product?.title && product.variants?.length && product.variants.every((v: any) => v.sku && v.name && !/待核对|未读取/.test(v.name) && Number(v.cost) > 0))
            return {product};
          lastError = '规格或采购价未完整读取，请检查任务页或手动采集后恢复';
        }
      } catch (e) {
        lastError = (e as Error).message;
        if (/验证|登录/.test(lastError)) throw e;
      }
    }
    throw new Error(lastError);
  }
  async function poll() {
    if (running) return;
    running = true;
    try {
      const c = await config();
      if (!c.automationEnabled) return;
      if (!(await browser.permissions.contains(permissions))) throw new Error('1688 自动任务权限已撤销，请重新启用');
      await submitPending();
      // A worker can be terminated by Edge. Never silently discard its leased task.
      const {automationCommand} = await browser.storage.local.get('automationCommand');
      if (automationCommand) {
        const old = automationCommand as Command;
        await browser.storage.local.set({automationResult: {id: old.id, leaseToken: old.leaseToken, error: {code: 'INTERRUPTED', message: '扩展任务中断，请检查任务页并恢复'}}});
        await submitPending();
      }
      const command = await call('claim', {}) as Command | null;
      if (!command) { await status('自动任务已启用，等待工作台任务'); return; }
      await browser.storage.local.set({automationCommand: command});
      let completion;
      try {
        completion = {id: command.id, leaseToken: command.leaseToken, result: await execute(command)};
      } catch (e) {
        completion = {id: command.id, leaseToken: command.leaseToken, error: {code: 'NEEDS_ATTENTION', message: (e as Error).message}};
        await status((e as Error).message);
      }
      await browser.storage.local.set({automationResult: completion});
      await submitPending();
      if (!completion.error) await status('本步骤已提交；初审和复审请回工作台完成');
    } catch (e) { await status((e as Error).message); }
    finally { running = false; }
  }
  browser.alarms.onAlarm.addListener((alarm) => { if (alarm.name === 'shelf-agent') void poll(); });
  browser.runtime.onMessage.addListener((message) => {
    if (message?.type === 'shelf-agent-poll') { void poll(); return Promise.resolve({ok: true}); }
  });
  void browser.alarms.create('shelf-agent', {periodInMinutes: 0.5});
  void poll();
});
