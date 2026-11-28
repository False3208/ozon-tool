<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../api';
import type { Draft, RequiredAttribute, AttributeValue, Variant } from '../types';
const props = defineProps<{ draft: Draft; fields: RequiredAttribute[] }>();
const filter = ref('');
const selected = reactive<Record<number, number[]>>({});
const text = reactive<Record<number, string>>({});
const options = reactive<Record<number, {id: number; value: string}[]>>({});
const chosen = reactive<Record<number, Record<number, string>>>({});
const loading = reactive<Record<number, boolean>>({});
const errors = reactive<Record<number, string>>({});
const generations: Record<number, number> = {};
const targets = computed(() => props.draft.variants.filter(v => !filter.value.trim() ||
  `${v.name} ${v.sku}`.toLowerCase().includes(filter.value.trim().toLowerCase())));
function values(v: Variant, id: number) {
  return [...props.draft.attributes, ...(v.attributes || [])].reverse().find(a => Number(a.id) === Number(id))?.values || [];
}
function missing(field: RequiredAttribute) {
  return props.draft.variants.filter(v => {
    const items = values(v, field.id);
    return !items.length || (field.dictionary_id
      ? items.some(x => !(Number(x.dictionary_value_id) > 0))
      : items.every(x => !String(x.value || '').trim()));
  }).length;
}
async function search(field: RequiredAttribute, query: string) {
  const generation = generations[field.id] = (generations[field.id] || 0) + 1;
  loading[field.id] = true;
  errors[field.id] = '';
  try {
    const result = await api(`/stores/${props.draft.storeId}/values`, {
      categoryId: props.draft.categoryId, typeId: props.draft.typeId, attributeId: field.id, query,
    });
    if (generations[field.id] !== generation) return;
    options[field.id] = result.result || [];
    chosen[field.id] ||= {};
    for (const item of options[field.id]) chosen[field.id][item.id] = item.value;
    if (!options[field.id].length) errors[field.id] = '未找到选项，请尝试其他名称或俄文名称。';
  } catch (error) {
    if (generations[field.id] === generation) errors[field.id] = (error as Error).message;
  } finally {
    if (generations[field.id] === generation) loading[field.id] = false;
  }
}
function apply(field: RequiredAttribute) {
  const items: AttributeValue[] = field.dictionary_id
    ? (selected[field.id] || []).map(id => ({dictionary_value_id:id,value:chosen[field.id]?.[id]}))
    : (field.is_collection ? (text[field.id] || '').split(/[;；]/) : [text[field.id] || ''])
      .map(value => ({value:value.trim()})).filter(x => x.value);
  if (!items.length || !targets.value.length) return ElMessage.warning('请先填写选项并选择要应用的规格');
  if (field.max_value_count && items.length > field.max_value_count)
    return ElMessage.warning(`最多填写 ${field.max_value_count} 个值`);
  for (const v of targets.value) {
    v.attributes = [...(v.attributes || []).filter(a => Number(a.id) !== Number(field.id)),
      {id:field.id,complex_id:field.attribute_complex_id || 0,values:items.map(x => ({...x}))}];
  }
  ElMessage.success(`已填写 ${targets.value.length} 个规格，点击底部按钮保存并重新校验`);
}
</script>
<template>
  <section class="required-repair panel mt">
    <h3>补齐发布必填信息</h3>
    <p class="muted">同一项只显示一次。共用信息可应用到全部规格；尺码、颜色不同时，先按规格名称或 SKU 筛选再填写。</p>
    <el-input v-model="filter" aria-label="筛选要填写的规格" clearable placeholder="筛选规格，如 / S 或 8003；留空为全部规格" />
    <p>当前将应用到 {{ targets.length }} / {{ draft.variants.length }} 个规格。填写会替换这些规格的同名属性。</p>
    <details v-if="targets.length"><summary>查看当前规格及已填写内容</summary>
      <div class="repair-preview"><div v-for="v in targets" :key="v.sku"><strong>{{ v.name }}</strong><small> · {{ v.sku }}</small>
        <div v-for="field in fields" :key="field.id">{{ field.name }}：{{ values(v, field.id).map(x => x.value || x.dictionary_value_id).join('；') || '未填写' }}</div>
      </div></div>
    </details>
    <div v-for="field in fields" :key="field.id" class="repair-field">
      <label :id="`required-label-${field.id}`">{{ field.name }} <span class="muted">（{{ missing(field) ? `还有 ${missing(field)} 个规格待补齐` : '已填写，待重新校验' }}）</span></label>
      <details v-if="field.description"><summary class="muted">填写说明</summary><p>{{ field.description }}</p></details>
      <el-select v-if="field.dictionary_id" v-model="selected[field.id]" multiple filterable remote
        :multiple-limit="field.is_collection ? (field.max_value_count || 0) : 1"
        :aria-labelledby="`required-label-${field.id}`" :loading="loading[field.id]"
        :remote-method="(query: string) => search(field, query)" @visible-change="(open: boolean) => open && search(field, '')"
        placeholder="输入名称搜索平台选项" style="width:100%">
        <el-option v-for="item in options[field.id] || []" :key="item.id" :label="item.value" :value="item.id" />
      </el-select>
      <el-input v-else v-model="text[field.id]" :aria-labelledby="`required-label-${field.id}`" :placeholder="field.is_collection ? '多个值用分号分隔' : '填写实际商品信息'" />
      <p v-if="errors[field.id]" role="alert">{{ errors[field.id] }}</p>
      <el-button class="mt" :disabled="!targets.length" @click="apply(field)">应用到当前 {{ targets.length }} 个规格</el-button>
    </div>
    <p class="muted">填写仅暂存在当前草稿中；点击底部“保存、校验并发布”后提交。请按实际商品信息填写，尺码以货源尺码表为准。</p>
  </section>
</template>
<style scoped>
.repair-field { border-top: 1px solid var(--el-border-color); margin-top: 18px; padding-top: 16px; }
.repair-field label { display: block; margin-bottom: 8px; }
.repair-field details { margin-bottom: 8px; }
.repair-preview { max-height: 280px; overflow: auto; overflow-wrap: anywhere; }
.repair-preview > div { padding: 10px 0; border-bottom: 1px solid var(--el-border-color); }
</style>
