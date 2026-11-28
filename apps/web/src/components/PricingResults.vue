<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { applyPricePreview, createPricePreview } from '../../../../packages/core/pricing.mjs';
import type { Draft } from '../types';
const props = defineProps<{ draft: Draft; persist?: boolean; busy?: boolean }>();
const emit = defineEmits<{ apply: [draft: Draft] }>();
const prices = reactive<Record<string, number | undefined>>({});
const currency = ref(props.draft.currency);
const error = ref('');
const preview = ref<ReturnType<typeof createPricePreview> | null>(null);
const groups = computed(() =>
  [...new Set(props.draft.variants.map((v) => v.cost))].map((cost) => ({
    cost,
    count: props.draft.variants.filter((v) => v.cost === cost).length,
  })),
);
watch(
  () => props.draft.currency,
  (value) => {
    currency.value = value;
  },
);
watch([() => JSON.stringify(props.draft), () => JSON.stringify(prices), currency], () => {
  preview.value = null;
  error.value = '';
});
function calculatePreview() {
  try {
    preview.value = createPricePreview(
      props.draft,
      groups.value.map((g) => ({ cost: g.cost, price: prices[String(g.cost)] })),
      currency.value,
    );
    error.value = '';
  } catch (e) {
    preview.value = null;
    error.value = (e as Error).message;
  }
}
function apply() {
  try {
    if (preview.value) emit('apply', applyPricePreview(props.draft, preview.value));
  } catch (e) {
    error.value = (e as Error).message;
    preview.value = null;
  }
}
</script>
<template>
  <section class="panel mt pricing-results" style="padding: 20px">
    <h3>将定价器结果填入售价</h3>
    <p class="muted">
      在原定价器中选择商品类型，按下方采购价及包装计算，将最终售价填写到对应采购价组。相同采购价的规格将使用同一售价；不同规格费用不同时，请在草稿中单独调整。
    </p>
    <p>
      <a
        href="https://pricing-workbench.xian.chatgpt.site/"
        target="_blank"
        rel="noopener noreferrer"
        >打开原定价器 ↗</a
      >
    </p>
    <p class="muted">
      包装：{{ draft.weight || '未填' }} g · {{ draft.depth || '未填' }} ×
      {{ draft.width || '未填' }} × {{ draft.height || '未填' }} mm。当前草稿币种：<b>{{
        draft.currency
      }}</b
      >。
    </p>
    <el-form label-position="top">
      <el-form-item label="定价结果币种">
        <el-select v-model="currency" style="width: 180px" :disabled="busy">
          <el-option
            v-for="code in ['RUB', 'CNY', 'USD', 'EUR']"
            :key="code"
            :label="code"
            :value="code"
          />
        </el-select>
      </el-form-item>
      <div class="form-grid three">
        <el-form-item
          v-for="group in groups"
          :key="String(group.cost)"
          :label="`采购价 ${group.cost ?? '未填'} CNY · ${group.count} 个规格`"
        >
          <el-input-number
            v-model="prices[String(group.cost)]"
            :aria-label="`采购价 ${group.cost} 的售价`"
            :min="0"
            :precision="2"
            :controls="false"
            :disabled="busy"
            placeholder="填写计算出的售价"
            style="width: 100%"
          />
        </el-form-item>
      </div>
    </el-form>
    <el-alert v-if="error" :title="error" type="warning" :closable="false" class="mb" />
    <el-button :disabled="busy || !groups.length" @click="calculatePreview"
      >预览各规格售价</el-button
    >
    <template v-if="preview">
      <p>
        以下 {{ preview.rows.length }} 个规格的现有售价（包括手动售价）将替换为新售价，币种为
        {{ preview.currency }}。
      </p>
      <el-table :data="preview.rows" max-height="360">
        <el-table-column prop="sku" label="SKU" min-width="140" />
        <el-table-column prop="name" label="规格" min-width="140" />
        <el-table-column prop="cost" label="采购价 CNY" width="120" />
        <el-table-column prop="oldPrice" :label="`原售价 ${preview.currency}`" width="140" />
        <el-table-column prop="price" :label="`新售价 ${preview.currency}`" width="140" />
      </el-table>
      <el-button type="primary" class="mt" :loading="busy" @click="apply">{{
        persist ? '保存售价到平台草稿' : '填入当前草稿'
      }}</el-button>
      <p class="muted">
        {{
          persist
            ? '保存后生成草稿新版本，可在平台草稿继续编辑。'
            : '填入后仍可手动调整，点击草稿底部“保存草稿”后生效。'
        }}
      </p>
    </template>
  </section>
</template>
