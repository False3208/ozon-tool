import { defineConfig } from 'wxt';
export default defineConfig({
  manifest: {
    name: '拾货 · 1688 商品采集',
    description: '主动采集或启用工作台自动找货任务，资料入库后人工审核。',
    version: '0.2.3',
    permissions: ['activeTab', 'scripting', 'storage', 'alarms'],
    optional_host_permissions: ['https://*.1688.com/*'],
    host_permissions: ['http://127.0.0.1/*'],
    action: { default_title: '采集到拾货工作台' },
  },
});
