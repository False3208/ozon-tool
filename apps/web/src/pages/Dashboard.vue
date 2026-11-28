<script setup lang="ts">
import { computed, ref } from 'vue';
import { api, state, run, refresh, date, jobLabels, jobTone } from '../api';
import Icon from '../components/Icon.vue';
const emit = defineEmits<{ navigate: [page: string] }>();
const loading = ref(false);
const stats = computed(() => [
  {
    name: '已采集商品',
    value: state.products.length,
    icon: 'box',
    note: '你的货源商品资料库',
    page: 'products',
  },
  {
    name: '待整理草稿',
    value: state.drafts.length,
    icon: 'draft',
    note: '编辑、校验后再发布',
    page: 'drafts',
  },
  {
    name: '进行中任务',
    value: state.jobs.filter((x) => ['queued', 'submitting', 'submitted'].includes(x.status))
      .length,
    icon: 'send',
    note: '等待提交或平台处理',
    page: 'jobs',
  },
  {
    name: '需要关注',
    value: state.jobs.filter(
      (x) =>
        ['failed', 'uncertain'].includes(x.status) ||
        ['failed', 'uncertain', 'needs_review'].includes(x.result?.inventory?.status),
    ).length,
    icon: 'alert',
    note: '查看原因，核对后处理',
    page: 'jobs',
  },
]);
async function demo() {
  loading.value = true;
  await run(async () => {
    await api('/demo', {});
    await refresh();
  }, '示例已加入，仅供本地演练');
  loading.value = false;
}
</script>
<template>
  <div class="page-heading">
    <div>
      <div class="eyebrow">YOUR COMMERCE, CONNECTED</div>
      <h1>每一件好货，从这里出发<span class="heading-dot">.</span></h1>
      <p>整理货源，打磨商品，安心发布。今天也从容一点。</p>
    </div>
    <el-button type="primary" size="large" @click="emit('navigate', 'products')"
      ><Icon name="plus" :size="17" />采集 / 添加商品</el-button
    >
  </div>
  <div class="stat-grid">
    <button v-for="s in stats" :key="s.name" class="stat-card" @click="emit('navigate', s.page)">
      <div class="stat-top">
        <span>{{ s.name }}</span
        ><span class="stat-icon"><Icon :name="s.icon" /></span>
      </div>
      <strong>{{ s.value.toString().padStart(2, '0') }}</strong
      ><small>{{ s.note }}<Icon name="arrow" :size="15" /></small>
    </button>
  </div>
  <section class="journey-card">
    <div class="journey-intro">
      <span class="mini-label">从货源到新市场</span>
      <h2>一条清晰的上架路径</h2>
      <p>每个环节都有记录，每次提交都可追溯。</p>
    </div>
    <div class="journey-steps">
      <button
        v-for="(s, i) in [
          { name: '采集商品', hint: '保留原始资料', icon: 'box', page: 'products' },
          { name: '整理草稿', hint: '完善俄语与规格', icon: 'draft', page: 'drafts' },
          { name: '确认发布', hint: '检查价格与属性', icon: 'shield', page: 'drafts' },
          { name: '跟踪结果', hint: '查看平台处理状态', icon: 'send', page: 'jobs' },
        ]"
        :key="s.name"
        @click="emit('navigate', s.page)"
      >
        <span class="step-symbol"><Icon :name="s.icon" :size="23" /></span
        ><span
          ><b>{{ s.name }}</b
          ><small>{{ s.hint }}</small></span
        ><span class="step-number">0{{ i + 1 }}</span>
      </button>
    </div>
  </section>
  <div class="dashboard-grid">
    <section class="panel">
      <div class="panel-head">
        <h2>最近发布任务</h2>
        <button class="text-link" @click="emit('navigate', 'jobs')">
          查看全部 <Icon name="arrow" :size="15" />
        </button>
      </div>
      <div v-if="!state.jobs.length" class="empty-state">
        <div class="empty-icon"><Icon name="send" :size="32" /></div>
        <h3>下一件好商品，正在路上</h3>
        <p>完成草稿并确认发布后，任务会出现在这里。</p>
        <el-button @click="emit('navigate', 'drafts')">前往草稿箱</el-button>
      </div>
      <div v-else class="activity-list">
        <div v-for="j in state.jobs.slice(0, 5)" :key="j.id" class="activity-row">
          <span class="activity-icon"><Icon name="send" /></span>
          <div class="grow">
            <b>{{ j.snapshot.title || j.snapshot.sourceTitle }}</b
            ><small>{{ j.mode === 'demo' ? '本地演练' : 'Ozon' }} · {{ date(j.created_at) }}</small>
          </div>
          <el-tag :type="jobTone(j.status)" effect="light">{{ jobLabels[j.status] }}</el-tag>
        </div>
      </div>
    </section>
    <section class="panel launch-panel">
      <span class="mini-label">你的第一步</span>
      <h2>{{ state.products.length ? '把商品变成下一次机会' : '先熟悉，再开始' }}</h2>
      <p>用一组示例商品体验草稿编辑、校验和发布演练。演练不会向 Ozon 发送商品。</p>
      <div class="setup-list">
        <button @click="emit('navigate', 'stores')">
          <span :class="['setup-check', { done: state.stores.some((x) => x.mode === 'live') }]"
            >1</span
          ><span>连接你的 Ozon 店铺</span><Icon name="arrow" :size="16" /></button
        ><button @click="emit('navigate', 'settings')">
          <span class="setup-check">2</span><span>配对 Edge 采集扩展</span
          ><Icon name="arrow" :size="16" />
        </button>
      </div>
      <el-button :loading="loading" @click="demo" class="demo-button"
        >{{
          state.products.some((x) => x.sourceKey === 'demo-storage-box')
            ? '更新示例资料'
            : '载入示例，体验流程'
        }}<Icon name="arrow" :size="16"
      /></el-button>
    </section>
  </div>
  <section class="panel events-panel">
    <div class="panel-head">
      <h2>工作动态</h2>
      <span class="muted">最近 20 条操作</span>
    </div>
    <div v-if="!state.events.length" class="inline-empty">
      工作空间已准备好。添加第一件商品，开始记录你的上架流程。
    </div>
    <div v-for="event in state.events.slice(0, 4)" :key="event.id" class="event-row">
      <span class="event-dot" /><span>{{ event.message }}</span
      ><time>{{ date(event.created_at) }}</time>
    </div>
  </section>
</template>
