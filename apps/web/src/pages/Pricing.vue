<script setup lang="ts">
import { ref } from 'vue';
import { ElMessage } from 'element-plus';
import { api, refresh, run, state } from '../api';
import type { Draft } from '../types';
import FullPricing from '../components/FullPricing.vue';
const selectedId = ref('');
const draft = ref<Draft | null>(null);
const busy = ref(false);
function selectDraft() {
  const current = state.drafts.find((d) => d.id === selectedId.value);
  draft.value = current ? JSON.parse(JSON.stringify(current)) : null;
}
async function save(updated: Draft) {
  if (busy.value) return;
  busy.value = true;
  await run(async () => {
    const result = await api<Draft>(`/drafts/${updated.id}`, updated);
    await refresh();
    // Mount the next revision's inputs in their enabled state. Element Plus
    // initializes input-number aria-disabled only when the input is mounted.
    busy.value = false;
    draft.value = result;
    ElMessage.success('售价已保存到平台草稿');
  });
  busy.value = false;
}
</script>
<template>
  <div class="page-heading">
    <div>
      <div class="eyebrow">PRICING WORKSPACE</div>
      <h1>定价工作台</h1>
      <p>按目标利润率自动计算各规格售价，保存到平台草稿。</p>
    </div>
    <a
      class="quiet-badge"
      href="https://pricing-workbench.xian.chatgpt.site/"
      target="_blank"
      rel="noopener noreferrer"
      >打开原定价器 ↗</a
    >
  </div>
  <section class="panel" style="padding: 20px">
    <el-form label-position="top">
      <el-form-item label="选择要定价的平台草稿">
        <el-select
          v-model="selectedId"
          filterable
          :disabled="busy"
          placeholder="选择草稿"
          style="width: 100%"
          @change="selectDraft"
        >
          <el-option
            v-for="d in state.drafts"
            :key="d.id"
            :value="d.id"
            :label="`${d.sourceTitle || d.title} · ${state.stores.find((s) => s.id === d.storeId)?.name || '未选店铺'} · ${d.currency} · v${d.revision}`"
          />
        </el-select>
      </el-form-item>
    </el-form>
    <p v-if="!state.drafts.length" class="muted">还没有平台草稿，请先从商品资料库生成草稿。</p>
    <template v-if="draft">
      <p>
        {{ draft.sourceTitle || draft.title }} · {{ draft.variants.length }} 个规格 · v{{
          draft.revision
        }}
      </p>
      <el-alert
        v-if="state.drafts.find((d) => d.id === draft!.id)?.revision !== draft.revision"
        title="草稿已有新版本。请重新载入后核对并预览，旧价格不会覆盖新版本。"
        type="warning"
        :closable="false"
        class="mb"
      />
      <el-button :disabled="busy" @click="selectDraft">重新载入已保存草稿</el-button>
      <a href="#drafts" style="margin-left: 16px">前往平台草稿</a>
    </template>
  </section>
  <FullPricing
    :key="draft ? `${draft.id}:${draft.revision}` : 'standalone'"
    :draft="draft ?? undefined"
    persist
    :busy="busy"
    @apply="save"
  />
</template>
