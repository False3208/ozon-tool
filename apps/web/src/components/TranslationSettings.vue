<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { api, run } from '../api';
const profiles = ref<any[]>([]);
const active = ref('edge');
const provider = ref('deepseek');
const form = reactive({ baseUrl: '', model: '', key: '', hasKey: false });
const busy = ref(false);
const results = ref<any[]>([]);
const progress = ref('');
const runtime=ref<any>(null),runtimeBusy=ref(false);
async function checkRuntime(){runtimeBusy.value=true;await run(async()=>{runtime.value=await api('/model-runtime');});runtimeBusy.value=false;}
const samples = [
  {
    name: '服装',
    title: '女士啤酒节连衣裙，蓝色，尺码 S–XL',
    description:
      '材质：95% 聚酯纤维、5% 氨纶。套装含连衣裙和围裙，不含鞋子。款号 AB-102。包装尺寸 40 × 30 × 5 cm，包装重量 500 g。',
    facts: ['95', '5', 'AB-102', '40', '30', '500'],
  },
  {
    name: '家居',
    title: '透明带盖收纳盒，容量 12 L',
    description:
      '材质：PP。商品尺寸 30 × 20 × 20 cm。包装内含 1 个盒子和 1 个盖子。不适用于微波炉。',
    facts: ['PP', '30', '20', '1'],
  },
  {
    name: '电子配件',
    title: 'USB 有线鼠标，型号 M-200，黑色',
    description:
      '分辨率 1600 DPI，线长 1.5 m，3 个按键。仅支持有线连接，不支持蓝牙。包装内含 1 个鼠标。',
    facts: ['1600', 'DPI', '1.5', '3', '1'],
  },
];
function select() {
  const p = profiles.value.find((p) => p.id === provider.value);
  Object.assign(form, p || {}, { key: '' });
}
function accept(c: any) {
  profiles.value = c.profiles;
  active.value = c.active;
  select();
}
onMounted(() => run(async () => accept(await api('/translation/config'))));
async function save(activate: boolean) {
  busy.value = true;
  await run(
    async () =>
      accept(await api('/translation/config', { ...form, provider: provider.value, activate })),
    '翻译配置已保存',
  );
  busy.value = false;
}
async function test() {
  busy.value = true;
  const selected = provider.value;
  await run(async () => {
    accept(await api('/translation/config', { ...form, provider: selected, activate: false }));
    let fingerprint: string | undefined;
    const texts = samples.flatMap((s) => [s.title, s.description]);
    for (const to of ['ru', 'en']) {
      progress.value = `正在测试 ${selected} · ${to === 'ru' ? '俄语' : '英语'}…`;
      const translated = await api('/translation', {
        provider: selected,
        fingerprint,
        from: 'zh-CHS',
        to,
        texts,
      });
      fingerprint = translated.fingerprint;
      // Keep the forward result visible even if backtranslation fails.
      const row: any = {
        provider: selected,
        model: translated.model,
        language: to === 'ru' ? '俄语' : '英语',
        ...translated,
        back: [],
        at: new Date().toLocaleString(),
      };
      row.missing = samples.flatMap((s, i) =>
        s.facts
          .filter((f) => !translated.texts[i * 2 + 1].replace(/,/g, '.').includes(f))
          .map((f) => `${s.name}：${f}`),
      );
      results.value.unshift(row);
      const back = await api('/translation', {
        provider: selected,
        fingerprint,
        from: to,
        to: 'zh-CHS',
        texts: translated.texts,
      });
      results.value[0] = { ...row, back: back.texts };
    }
  });
  progress.value = '';
  busy.value = false;
}
</script>
<template>
  <section class="panel settings-card mb">
    <h2>俄语 / 英语 · 电商翻译</h2>
    <el-button :loading="runtimeBusy" @click="checkRuntime">检查本机译图模型状态</el-button>
    <el-alert v-if="runtime" :title="runtime.message" :type="runtime.ready?'success':'warning'" :closable="false" class="mt" />
    <p class="muted">
      当前默认：{{
        profiles.find((p) => p.id === active)?.label || active
      }}。各服务密钥独立加密保存，只在本机填写。云端调用需要可用额度；本地兼容模型需自行启动服务。
    </p>
    <el-form label-position="top" :disabled="busy">
      <el-form-item label="翻译服务"
        ><el-select v-model="provider" @change="select"
          ><el-option v-for="p in profiles" :key="p.id" :label="p.label" :value="p.id" /></el-select
      ></el-form-item>
      <template v-if="provider !== 'edge'">
        <el-form-item label="翻译接口地址"
          ><el-input v-model="form.baseUrl" :disabled="provider !== 'custom'"
        /></el-form-item>
        <el-form-item label="翻译模型名称"
          ><el-input v-model="form.model" placeholder="填写账户可用的模型 ID"
        /></el-form-item>
        <el-form-item
          :label="
            form.hasKey
              ? '翻译 API 密钥（已保存，留空保留）'
              : '翻译 API 密钥（本地免密服务可留空）'
          "
          ><el-input v-model="form.key" type="password" autocomplete="new-password"
        /></el-form-item>
      </template>
      <div class="actions">
        <el-button @click="save(false)">保存翻译配置</el-button
        ><el-button type="primary" @click="save(true)">保存并设为默认翻译</el-button>
      </div>
    </el-form>
    <el-collapse class="mt"
      ><el-collapse-item title="电商测试文案与核对要点" name="samples"
        ><div v-for="s in samples" :key="s.name">
          <b>{{ s.title }}</b>
          <p>{{ s.description }}</p>
        </div>
        <p class="muted">
          核对材质比例、尺寸单位、SKU、否定条件和包装内容。数字检查只作提示，回译一致也不能证明译文准确。
        </p></el-collapse-item
      ></el-collapse
    >
    <p class="muted">
      测试仅发送上方三组虚构文案及其译文，包含俄语、英语与中文回译，最多 4
      次调用。不会修改商品或草稿。切换模型后可再次测试并在下方比较；离开页面会清空测试展示。
    </p>
    <el-button :loading="busy" @click="test">保存并测试俄语和英语</el-button>
    <p role="status">{{ progress }}</p>
    <article v-for="(r, index) in results" :key="index" class="panel mt" style="padding: 16px">
      <b>{{ r.provider }} · {{ r.model }} · {{ r.language }}</b>
      <p class="muted">
        {{ r.at }} · {{ r.cached ? '命中本地缓存' : '本次接口返回'
        }}<span v-if="r.elapsedMs"> · 原请求 {{ (r.elapsedMs / 1000).toFixed(1) }} 秒</span
        ><span v-if="r.usage?.completion_tokens">
          · 输出 {{ r.usage.completion_tokens }} tokens</span
        >
      </p>
      <el-alert
        :type="r.missing.length ? 'warning' : 'info'"
        :closable="false"
        :title="
          r.missing.length
            ? '请核对缺失的数字 / 型号：' + r.missing.join('、')
            : '抽查数字 / 型号未发现缺失，仍需核对术语、单位、否定条件。'
        "
      />
      <div v-for="(s, i) in samples" :key="s.name" class="mt">
        <b>{{ s.name }}：{{ r.texts[i * 2] }}</b>
        <p class="preserve">{{ r.texts[i * 2 + 1] }}</p>
        <p class="muted preserve">
          中文回译：{{ r.back[i * 2] || '未完成' }}<br />{{ r.back[i * 2 + 1] }}
        </p>
      </div>
    </article>
  </section>
</template>
