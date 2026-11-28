<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue';
import { api } from '../api';
import type { Draft } from '../types';
import {
  applyDraftPricing,
  productForDraft,
  PRICING_ENGINE,
} from '../../../../packages/core/pricing-integration.mjs';
const props = defineProps<{ draft?: Draft; persist?: boolean; busy?: boolean }>();
const emit = defineEmits<{ apply: [draft: Draft] }>();
const frame = ref<HTMLIFrameElement>();
const ready = ref(false);
const calculating = ref(false);
const error = ref('');
const preview = ref<any>(null);
let requestId = '';
let generation = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let latestProduct: any = null;
let lastProductKey = '';
let lastDraftInputs = '';
let initialProductKey = '';
const applied = ref(false);
function productKey(product: any) {
  const { price, evidence, ...inputs } = product;
  return JSON.stringify(inputs);
}
function draftInputs(draft?: Draft) {
  if (!draft) return '';
  return JSON.stringify([
    draft.id,
    draft.revision,
    draft.sourceTitle,
    draft.title,
    draft.currency,
    draft.weight,
    draft.depth,
    draft.width,
    draft.height,
    draft.variants.map((v) => [v.sku, v.cost]),
  ]);
}
function sendDraft() {
  if (!ready.value || !props.draft) return;
  try {
    generation++;
    preview.value = null;
    error.value = '';
    requestId = crypto.randomUUID();
    const firstBinding = !lastDraftInputs;
    lastDraftInputs = draftInputs(props.draft);
    const product = productForDraft(
      latestProduct && !firstBinding
        ? { ...props.draft, pricingConfig: { engine: PRICING_ENGINE, product: latestProduct } }
        : props.draft,
    );
    lastProductKey = '';
    if (
      firstBinding &&
      props.draft.pricingConfig &&
      props.draft.variants.every((v) => Number(v.price) > 0)
    )
      initialProductKey = productKey(product);
    frame.value?.contentWindow?.postMessage(
      {
        type: 'shelf-pricing:init',
        requestId,
        label: `${props.draft.sourceTitle || props.draft.title} · ${props.draft.variants.length} 个规格 · ${props.draft.currency}`,
        product,
      },
      location.origin,
    );
  } catch (e) {
    error.value = (e as Error).message;
  }
}
watch(
  () => JSON.stringify(props.draft),
  () => {
    generation++;
    clearTimeout(timer);
    calculating.value = false;
    preview.value = null;
    if (draftInputs(props.draft) !== lastDraftInputs) sendDraft();
  },
);
function receive(event: MessageEvent) {
  if (event.origin !== location.origin || event.source !== frame.value?.contentWindow) return;
  if (event.data?.type === 'shelf-pricing:ready') {
    ready.value = true;
    sendDraft();
    return;
  }
  if (!props.draft || event.data?.requestId !== requestId) return;
  if (event.data.type !== 'shelf-pricing:changed' || !event.data.product) return;
  latestProduct = event.data.product;
  const key = productKey(latestProduct);
  if (key === lastProductKey) return;
  lastProductKey = key;
  if (key !== initialProductKey) initialProductKey = '';
  generation++;
  clearTimeout(timer);
  preview.value = null;
  applied.value = false;
  calculating.value = true;
  timer = setTimeout(() => void calculateAll(), 350);
}
async function calculateAll() {
  if (!props.draft || props.busy) {
    calculating.value = false;
    return;
  }
  error.value = '';
  const currentGeneration = generation;
  try {
    const result = await api('/pricing/preview', {
      draft: props.draft,
      product: latestProduct,
    });
    if (generation !== currentGeneration) return;
    preview.value = result;
    if (!props.persist && !initialProductKey) {
      const updated = applyDraftPricing(props.draft, result);
      lastDraftInputs = draftInputs(updated);
      applied.value = true;
      emit('apply', updated);
    }
  } catch (e) {
    if (generation === currentGeneration) error.value = '未更新售价：' + (e as Error).message;
  } finally {
    if (generation === currentGeneration) calculating.value = false;
  }
}
function apply() {
  try {
    if (props.draft && preview.value) emit('apply', applyDraftPricing(props.draft, preview.value));
  } catch (e) {
    error.value = (e as Error).message;
    preview.value = null;
  }
}
onMounted(() => window.addEventListener('message', receive));
onUnmounted(() => {
  generation++;
  clearTimeout(timer);
  window.removeEventListener('message', receive);
});
</script>
<template>
  <section class="mt full-pricing">
    <div class="mb" :class="{ panel: persist }" style="padding: 12px">
      <p v-if="draft" class="muted">
        {{
          persist
            ? '自动计算各规格售价，保存后写入平台草稿。'
            : '自动按目标利润率填写上方各规格售价，可手动修改；点击底部“保存草稿”后生效。'
        }}
      </p>
      <p v-else class="muted">可直接试算；选择上方平台草稿后，可逐规格计算并保存售价。</p>
      <p v-if="!ready" class="muted">正在载入本地定价器…</p>
      <p v-if="calculating" class="muted">正在按各规格采购价计算…</p>
      <p v-else-if="applied" class="muted" role="status">已自动填写各规格售价。</p>
      <el-alert v-if="error" :title="error" type="warning" :closable="false" class="mt" />
      <template v-if="preview && persist">
        <p>
          将替换 {{ preview.rows.length }} 个规格的售价（{{ preview.currency }}），目标利润率
          {{ preview.config.product.target }}%。
        </p>
        <p class="muted">
          包装同步为 {{ preview.packaging.weight }} g · {{ preview.packaging.depth }} ×
          {{ preview.packaging.width }} ×
          {{ preview.packaging.height }} mm。佣金和运费采用定价器当前选定的参数。
        </p>
        <el-table :data="preview.rows" max-height="360" class="pricing-preview">
          <el-table-column prop="sku" label="SKU" min-width="140" />
          <el-table-column prop="name" label="规格" min-width="130" />
          <el-table-column prop="cost" label="采购价 CNY" width="120" />
          <el-table-column prop="oldPrice" :label="`原售价 ${preview.currency}`" width="140" />
          <el-table-column prop="price" :label="`计算售价 ${preview.currency}`" width="150" />
          <el-table-column prop="freight" label="运费 CNY" width="110" />
          <el-table-column label="利润率" width="100"
            ><template #default="{ row }">{{ row.margin.toFixed(2) }}%</template></el-table-column
          >
        </el-table>
        <el-button type="primary" class="mt" :loading="busy" @click="apply">{{
          persist ? '保存计算售价到平台草稿' : '填入当前草稿'
        }}</el-button>
        <p class="muted">
          {{
            persist
              ? '保存为草稿新版本，可继续手动改单价。'
              : '填入后可继续手动改单价，点击底部“保存草稿”后生效。'
          }}
        </p>
      </template>
    </div>
    <iframe ref="frame" src="/pricing-tool/" title="完整定价器" class="calculator-frame" />
  </section>
</template>
<style scoped>
.calculator-frame {
  width: 100%;
  height: 1050px;
  border: 1px solid #dde5df;
  border-radius: 12px;
  background: #f3f6fc;
}
.full-pricing {
  min-width: 0;
}
</style>
