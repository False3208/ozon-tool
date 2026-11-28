<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { state, api, run } from '../api';
import { translationSession } from '../translation';
import type { Draft } from '../types';
const props = defineProps<{ draft: Draft }>();
const language = ref<'russian' | 'english'>('russian');
const busy = ref(false);
const provider = ref('edge');
const profiles = ref<any[]>([]);
onMounted(() =>
  run(async () => {
    const config = await api('/translation/config');
    profiles.value = config.profiles;
    provider.value = config.active;
  }),
);
const source = computed(() =>
  [...state.products, ...state.deletedProducts].find((p) => p.id === props.draft.product_id),
);
const titleZh = ref(source.value?.title || props.draft.sourceTitle);
const descriptionZh = ref(
  source.value?.description?.trim() ||
    [
      titleZh.value,
      ...(source.value?.sourceAttributes || []).map((a) => `${a.name}：${a.value}`),
    ].join('\n'),
);
const english = computed(() => props.draft.localizedContent?.english);
const englishStale = computed(
  () =>
    english.value &&
    (english.value.title !== english.value.translatedTitle ||
      english.value.description !== english.value.translatedDescription),
);
function original() {
  return language.value === 'russian'
    ? { title: props.draft.title, description: props.draft.description }
    : english.value || { title: '', description: '' };
}
async function translate(backOnly = false) {
  const target = language.value;
  const before = JSON.stringify(original());
  if (!backOnly && (original().title || original().description)) {
    try {
      await ElMessageBox.confirm(
        `将重新翻译并替换${target === 'russian' ? '俄语' : '英语'}文案？`,
        '重新翻译',
        { confirmButtonText: '替换文案', cancelButtonText: '取消' },
      );
    } catch {
      return;
    }
  }
  busy.value = true;
  await run(async () => {
    let content = original();
    const translateText = translationSession(provider.value);
    if (!backOnly) {
      if (!titleZh.value.trim() || !descriptionZh.value.trim())
        throw new Error('请先补齐待翻译的中文标题与描述');
      const texts = await translateText(
        [titleZh.value, descriptionZh.value],
        'chinese_simplified',
        target,
      );
      content = { title: texts[0], description: texts[1] };
    }
    if (!content.title || !content.description) throw new Error('请先填写目标语言标题与描述');
    const zh = await translateText(
      [content.title, content.description],
      target,
      'chinese_simplified',
    );
    if (target !== language.value || before !== JSON.stringify(original()))
      throw new Error('翻译期间文案发生修改，结果未覆盖修改，请重试');
    props.draft.localizedContent ||= {};
    props.draft.localizedContent[target] = {
      ...content,
      titleZh: zh[0],
      descriptionZh: zh[1],
      translatedTitle: content.title,
      translatedDescription: content.description,
    };
    if (target === 'russian') {
      props.draft.title = content.title;
      props.draft.description = content.description;
      props.draft.reviewTranslation = {
        title: zh[0],
        description: zh[1],
        titleRu: content.title,
        descriptionRu: content.description,
      };
    }
    ElMessage.success('译文和中文回译已填写，请核对并保存草稿');
  });
  busy.value = false;
}
</script>
<template>
  <section class="panel mb" style="padding: 16px">
    <div class="section-label">
      <b>商品文案翻译</b
      ><el-radio-group v-model="language" :disabled="busy"
        ><el-radio-button value="russian">俄语 · Ozon</el-radio-button
        ><el-radio-button value="english">英语 · 后续平台</el-radio-button></el-radio-group
      >
    </div>
    <p class="muted">
      点击后将下方文案发送给所选翻译服务。Gemini / DeepSeek
      请先在设置与维护填写密钥；本地模型需先启动。中文为译文回译，不能代替人工核对，不会上架到
      Ozon。
    </p>
    <el-select
      v-model="provider"
      :disabled="busy"
      aria-label="翻译服务"
      style="max-width: 360px"
      class="mb"
    >
      <el-option
        v-for="p in profiles"
        :key="p.id"
        :value="p.id"
        :label="p.label + (p.model ? ' · ' + p.model : '')"
      />
    </el-select>
    <el-collapse
      ><el-collapse-item title="查看 / 修改待翻译中文资料" name="source"
        ><el-form label-position="top">
          <el-form-item label="中文标题"
            ><el-input v-model="titleZh" :disabled="busy"
          /></el-form-item>
          <el-form-item label="中文商品描述（按采集资料整理，可删去营销词）"
            ><el-input v-model="descriptionZh" type="textarea" :rows="5" :disabled="busy"
          /></el-form-item> </el-form></el-collapse-item
    ></el-collapse>
    <div class="actions mt">
      <el-button type="primary" :loading="busy" @click="translate(false)"
        >自动填写{{ language === 'russian' ? '俄语' : '英语' }}与中文对照</el-button
      ><el-button :disabled="busy" @click="translate(true)">按现有译文更新中文对照</el-button>
    </div>
    <el-form v-if="language === 'english' && english" label-position="top" class="mt">
      <el-form-item label="英语标题（本地备用，不提交到 Ozon）"
        ><el-input v-model="english.title"
      /></el-form-item>
      <el-form-item label="英语商品描述"
        ><el-input v-model="english.description" type="textarea" :rows="5"
      /></el-form-item>
      <el-alert
        v-if="englishStale"
        title="英语已修改，中文对照已过期，请更新对照。"
        type="warning"
        :closable="false"
      />
      <b>中文对照 · 仅编辑页显示</b>
      <p>{{ english.titleZh }}</p>
      <p class="preserve">{{ english.descriptionZh }}</p>
    </el-form>
  </section>
</template>
