<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { connection, refresh, state } from './api';
import Icon from './components/Icon.vue';
import Dashboard from './pages/Dashboard.vue';
import Products from './pages/Products.vue';
import Drafts from './pages/Drafts.vue';
import Jobs from './pages/Jobs.vue';
import Stores from './pages/Stores.vue';
import Settings from './pages/Settings.vue';
import Workflows from './pages/Workflows.vue';
import Pricing from './pages/Pricing.vue';
import Standards from './pages/Standards.vue';
const nav = [
  { id: 'home', name: '工作台', icon: 'home' },
  { id: 'workflows', name: 'Agent 工作流', icon: 'send' },
  { id: 'products', name: '商品资料库', icon: 'box' },
  { id: 'drafts', name: '平台草稿', icon: 'draft' },
  { id: 'pricing', name: '定价工作台', icon: 'calculator' },
  { id: 'standards', name: '标准库', icon: 'draft' },
  { id: 'jobs', name: '发布任务', icon: 'send' },
  { id: 'stores', name: '店铺管理', icon: 'store' },
  { id: 'settings', name: '设置与维护', icon: 'settings' },
];
const page = ref(location.hash.slice(1) || 'home');
const selected = computed(() => nav.find((n) => n.id === page.value) || nav[0]);
const go = (id: string) => {
  location.hash = id;
  page.value = id;
};
const hash = () => {
  page.value = location.hash.slice(1) || 'home';
};
let timer: ReturnType<typeof setInterval>;
onMounted(() => {
  void refresh();
  window.addEventListener('hashchange', hash);
  timer = setInterval(() => {
    if (document.visibilityState === 'visible') refresh();
  }, 6000);
});
onUnmounted(() => {
  clearInterval(timer);
  window.removeEventListener('hashchange', hash);
});
</script>
<template>
  <div class="workspace-shell">
    <aside class="sidebar">
      <a class="brand" href="#home"
        ><span class="brand-mark"><Icon name="box" :size="25" /></span
        ><span>拾货<span class="brand-sub">SHELF WORKSPACE</span></span></a
      >
      <div class="workspace-picker">
        <span class="avatar">我</span>
        <div><b>我的电商工作室</b><small>个人工作空间</small></div>
        <Icon name="down" :size="15" />
      </div>
      <div class="nav-caption">工作空间</div>
      <nav>
        <button
          v-for="item in nav"
          :key="item.id"
          :class="['nav-item', { active: selected.id === item.id }]"
          :aria-label="item.name"
          :title="item.name"
          @click="go(item.id)"
        >
          <Icon :name="item.icon" /><span>{{ item.name }}</span
          ><span v-if="item.id === 'drafts' && state.drafts.length" class="nav-count">{{
            state.drafts.length
          }}</span>
        </button>
      </nav>
      <div class="sidebar-bottom">
        <div class="local-card">
          <span class="online-dot" /><b>本地工作模式</b>
          <p>数据保存在你的电脑<br />每一次发布，由你确认</p>
        </div>
        <div class="sidebar-version"><span>拾货 v0.1.0</span><span>个人版</span></div>
      </div>
    </aside>
    <div class="main-shell">
      <header class="topbar">
        <div class="breadcrumb">
          工作空间 <span>/</span><b>{{ selected.name }}</b>
        </div>
        <div class="topbar-right">
          <span class="connection"
            ><i :class="['online-dot', { offline: connection.error }]" />{{
              connection.error ? '连接中断' : '本地服务已连接'
            }}</span
          ><button class="icon-button" @click="refresh" aria-label="刷新数据">
            <Icon name="refresh" :size="18" /></button
          ><span class="avatar round">我</span>
        </div>
      </header>
      <main>
        <el-alert
          v-if="connection.error"
          :title="connection.error"
          type="error"
          :closable="false"
          show-icon
          class="mb"
        />
        <Dashboard v-if="selected.id === 'home'" @navigate="go" />
        <Workflows v-else-if="selected.id === 'workflows'" />
        <Products v-else-if="selected.id === 'products'" @navigate="go" />
        <Drafts v-else-if="selected.id === 'drafts'" />
        <Pricing v-else-if="selected.id === 'pricing'" />
        <Standards v-else-if="selected.id === 'standards'" />
        <Jobs v-else-if="selected.id === 'jobs'" />
        <Stores v-else-if="selected.id === 'stores'" />
        <Settings v-else />
      </main>
      <footer class="page-footer">
        <span>拾货，让每件好商品找到新市场。</span><span>本地存储 · 人工确认 · 多平台预留</span>
      </footer>
    </div>
  </div>
</template>
