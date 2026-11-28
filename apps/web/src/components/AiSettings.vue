<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { api, run } from '../api';
const config = reactive({ baseUrl: '', model: '', key: '', hasKey: false });
const busy = ref(false);
onMounted(() => run(async () => Object.assign(config, await api('/assistant/config'))));
async function save() {
  busy.value = true;
  await run(async () => {
    Object.assign(config, await api('/assistant/config', config));
    config.key = '';
  }, '模型配置已加密保存在本机');
  busy.value = false;
}
</script>
<template>
  <section class="panel settings-card mt">
    <h2>俄语文案与中文对照</h2>
    <p class="muted">
      支持 Chat Completions 兼容接口，需支持 JSON
      输出。点击草稿中的生成按钮时，将商品文字资料和类目候选发送到你配置的服务；不会发送店铺密钥。模型结果需要核对。
    </p>
    <el-form label-position="top">
      <el-form-item label="接口基础地址（包含 /v1，如服务要求）"
        ><el-input
          v-model="config.baseUrl"
          placeholder="https://你的模型服务/v1 或 http://127.0.0.1:端口/v1"
      /></el-form-item>
      <el-form-item label="模型名称"><el-input v-model="config.model" /></el-form-item>
      <el-form-item
        :label="
          config.hasKey
            ? 'API 密钥（已保存，留空保留；换地址需重填）'
            : 'API 密钥（本地免密模型可留空）'
        "
        ><el-input v-model="config.key" type="password" autocomplete="new-password"
      /></el-form-item> </el-form
    ><el-button :loading="busy" type="primary" @click="save">保存模型配置</el-button>
  </section>
</template>
