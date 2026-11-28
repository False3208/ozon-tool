<script setup lang="ts">
import { reactive, ref } from 'vue';
import { api, state, run, refresh, date } from '../api';
import type { Store } from '../types';
import Icon from '../components/Icon.vue';
const dialog = ref(false);
const busy = ref(false);
const testing = ref('');
const warehouses = ref<any[] | null>(null);
const form = reactive({
  id: '',
  name: '',
  mode: 'live',
  currency: '',
  clientId: '',
  apiKey: '',
});
function edit(s?: Store) {
  Object.assign(form, {
    id: s?.id || '',
    name: s?.name || '',
    mode: s?.mode || 'live',
    currency: s?.currency || '',
    clientId: s?.clientId || '',
    apiKey: '',
  });
  dialog.value = true;
}
async function save() {
  busy.value = true;
  await run(async () => {
    await api('/stores', form);
    form.apiKey = '';
    dialog.value = false;
    await refresh();
  }, '店铺配置已保存');
  busy.value = false;
}
async function test(s: Store) {
  testing.value = s.id;
  await run(
    async () => {
      await api(`/stores/${s.id}/categories`, {});
      await refresh();
    },
    s.mode === 'demo' ? '演示店铺可用' : '连接成功，已读取类目',
  );
  testing.value = '';
}
async function warehouse(s: Store) {
  await run(async () => {
    warehouses.value = (await api(`/stores/${s.id}/warehouses`, {})).result || [];
  });
}
</script>
<template>
  <div class="page-heading">
    <div>
      <div class="eyebrow">YOUR SHOPS, ONE WORKSPACE</div>
      <h1>店铺管理</h1>
      <p>从一家 Ozon 店铺开始。店铺授权独立保存，后续可扩展更多销售平台。</p>
    </div>
    <el-button type="primary" size="large" @click="edit()"
      ><Icon name="plus" :size="17" />添加店铺</el-button
    >
  </div>
  <div class="store-grid">
    <article v-for="s in state.stores" :key="s.id" class="panel store-card">
      <div class="store-card-head">
        <span class="ozon-logo">OZON</span
        ><el-tag :type="s.mode === 'demo' ? 'info' : s.verifiedAt ? 'success' : 'warning'">{{
          s.mode === 'demo' ? '演示店铺' : s.verifiedAt ? '已连接' : '待验证'
        }}</el-tag>
      </div>
      <h2>{{ s.name }}</h2>
      <p>销售平台 Ozon <span class="divider">/</span> {{ s.currency }}</p>
      <dl class="store-details">
        <dt>Client ID</dt>
        <dd>{{ s.clientId || '演示账户' }}</dd>
        <dt>授权凭据</dt>
        <dd>{{ s.hasKey ? '已加密保存' : s.mode === 'demo' ? '无需密钥' : '未配置' }}</dd>
        <dt>最近连接</dt>
        <dd>{{ date(s.verifiedAt || undefined) }}</dd>
      </dl>
      <div class="actions">
        <el-button :loading="testing === s.id" @click="test(s)">测试连接</el-button
        ><el-button @click="warehouse(s)">查看仓库</el-button
        ><el-button link type="primary" @click="edit(s)">编辑</el-button>
      </div>
    </article>
    <button class="add-store-card" @click="edit()">
      <span><Icon name="plus" :size="27" /></span>
      <h3>连接一家新店铺</h3>
      <p>配置 Ozon Seller API 授权</p>
    </button>
  </div>
  <div class="notice-strip mt">
    <Icon name="shield" /><span
      >密钥仅在本机后端使用，通过 Windows 当前账户加密。浏览器不会收到已保存的 API Key。</span
    >
  </div>
  <el-dialog
    v-model="dialog"
    title="Ozon 店铺配置"
    width="560px"
    :close-on-click-modal="false"
    @closed="form.apiKey = ''"
    ><el-form label-position="top"
      ><el-form-item label="店铺名称" required
        ><el-input v-model="form.name" placeholder="例如：我的 Ozon 跨境店"
      /></el-form-item>
      <div class="form-grid">
        <el-form-item label="模式"
          ><el-select v-model="form.mode" :disabled="!!form.id"
            ><el-option label="真实店铺" value="live" /><el-option
              label="本地演示"
              value="demo" /></el-select></el-form-item
        ><el-form-item label="Ozon 合同币种" required
          ><el-select v-model="form.currency" placeholder="按 Ozon 后台选择"
            ><el-option
              v-for="c in ['RUB', 'CNY', 'USD', 'EUR']"
              :key="c"
              :label="c"
              :value="c" /></el-select
        ></el-form-item>
      </div>
      <p class="muted">必须与 Ozon 后台登记的合同币种一致。修改后重新打开草稿，按新币种计算售价；测试连接不校验合同币种。</p>
      <template v-if="form.mode === 'live'"
        ><el-form-item label="Client ID" required
          ><el-input v-model="form.clientId" autocomplete="off" /></el-form-item
        ><el-form-item
          :label="form.id ? 'API Key（留空保留现有密钥）' : 'API Key'"
          :required="!form.id"
          ><el-input
            v-model="form.apiKey"
            type="password"
            show-password
            autocomplete="new-password"
        /></el-form-item>
        <p class="muted">保存不会发布商品。保存后可通过“测试连接”读取类目，验证授权。</p></template
      ></el-form
    ><template #footer
      ><el-button @click="dialog = false">取消</el-button
      ><el-button type="primary" :loading="busy" @click="save">保存店铺</el-button></template
    ></el-dialog
  ><el-dialog
    :model-value="!!warehouses"
    title="店铺仓库（只读）"
    width="650px"
    @close="warehouses = null"
    ><el-table :data="warehouses || []"
      ><el-table-column prop="warehouse_id" label="仓库编号" /><el-table-column
        prop="name"
        label="仓库名称"
    /></el-table>
    <p class="muted">商品卡导入完成后，可在发布任务中选择仓库并确认库存。</p></el-dialog
  >
</template>
