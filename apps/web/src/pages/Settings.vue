<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { ElMessageBox } from 'element-plus';
import { api, run } from '../api';
import Icon from '../components/Icon.vue';
import AiSettings from '../components/AiSettings.vue';
import TranslationSettings from '../components/TranslationSettings.vue';
import ImagePublishingSettings from '../components/ImagePublishingSettings.vue';
const system = ref<any>(null);
const showToken = ref(false);
const busy = ref(false);
const backup = ref('');
const workspaceUrl=location.origin;
onMounted(() =>
  run(async () => {
    system.value = await api('/system');
  }),
);
async function makeBackup() {
  busy.value = true;
  await run(async () => {
    backup.value = (await api('/backup', {})).path;
  }, '数据库与本地图片已备份');
  busy.value = false;
}
async function reset() {
  try {
    await ElMessageBox.confirm('重置后，已配对的扩展需要填写新的配对码。', '重置配对码', {
      confirmButtonText: '重置',
      cancelButtonText: '取消',
    });
  } catch {
    return;
  }
  await run(async () => {
    await api('/pairing/reset', {});
    system.value = await api('/system');
  }, '配对码已重置');
}
async function copy() {
  await run(() => navigator.clipboard.writeText(system.value.pairingToken), '配对码已复制');
}
</script>
<template>
  <div class="page-heading">
    <div>
      <div class="eyebrow">BUILT TO KEEP GROWING</div>
      <h1>设置与维护</h1>
      <p>连接采集扩展，管理当前工作空间的数据和备份。</p>
    </div>
    <span class="quiet-badge">v{{ system?.version || '0.1.0' }}</span>
  </div>
  <TranslationSettings />
  <ImagePublishingSettings />
  <el-collapse class="mb"
    ><el-collapse-item title="高级：旧版俄语文案整理接口（独立配置）" name="legacy"
      ><AiSettings /></el-collapse-item
  ></el-collapse>
  <div class="settings-grid">
    <section class="panel settings-card">
      <span class="setting-icon"><Icon name="link" :size="23" /></span>
      <h2>连接 Edge 采集扩展</h2>
      <p class="muted">在你登录的 1688 页面主动采集，核对后发送到本机的资料库。</p>
      <ol class="instruction-list">
        <li>打开 Edge 的扩展管理页面，开启开发人员模式。</li>
        <li>下载并解压扩展，选择“加载解压缩的扩展”，选中解压后的目录。</li>
        <li>打开扩展，填写下方工作台网址和本机配对码，保存并允许连接，然后采集商品。</li>
      </ol>
      <p><a href="/downloads/shelf-extension.zip" download>下载 Edge / Chrome 采集扩展</a></p>
      <template><label class="small-label">本机扩展目录</label
      ><code class="path-block">{{ system?.root }}\apps\extension\.output\chrome-mv3</code></template
      ><label class="small-label">工作台网址</label
      ><code class="path-block">{{workspaceUrl}}</code
      ><label class="small-label">扩展配对码（仅用于本机采集）</label>
      <div class="token-row">
        <el-input
          :model-value="system?.pairingToken"
          :type="showToken ? 'text' : 'password'"
          readonly
        /><el-button @click="showToken = !showToken">{{ showToken ? '隐藏' : '显示' }}</el-button
        ><el-button @click="copy">复制</el-button>
      </div>
      <el-button link type="primary" class="mt" @click="reset">重置配对码</el-button>
    </section>
    <div>
      <section class="panel settings-card">
        <span class="setting-icon"><Icon name="shield" :size="23" /></span>
        <h2>数据与备份</h2>
        <p class="muted">数据库、图片和配置保存在项目目录。更新前先做一次完整备份。</p>
        <code class="path-block">{{ system?.root }}</code>
        <dl class="review-summary">
          <dt>数据库结构版本</dt>
          <dd>{{ system?.schema || 1 }}</dd>
          <dt>凭据保护</dt>
          <dd>Windows 当前账户加密</dd>
          <dt>备份范围</dt>
          <dd>当前工作空间数据库 + 图片</dd>
        </dl>
        <el-button type="primary" :loading="busy" @click="makeBackup"
          ><Icon name="download" :size="17" />立即备份</el-button
        ><el-alert
          v-if="backup"
          :title="`已保存：${backup}`"
          type="success"
          :closable="false"
          class="mt"
        />
      </section>
      <section class="panel settings-card mt">
        <h2>更新与扩展</h2>
        <p class="muted">平台和货源分别接入，界面、数据与任务处理独立维护。</p>
        <div class="integration-row">
          <b>1688</b><span class="source-badge">页面采集 · 需核对规格</span>
        </div>
        <div class="integration-row">
          <b>Ozon</b><span class="source-badge">API 接入 · 待店铺联调</span>
        </div>
        <div class="integration-row">
          <b>AI 文案 / 中文对照</b><span class="source-badge">配置模型后生成</span>
        </div>
        <p class="muted">
          升级和恢复步骤见项目内 README.md 与 docs/UPGRADING.md。升级程序不会覆盖
          data、media、backups 目录。
        </p>
      </section>
    </div>
  </div>
</template>
