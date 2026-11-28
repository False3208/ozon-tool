<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { changeDraftCurrency } from '../../../../packages/core/pricing-integration.mjs';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api, state, run, refresh } from '../api';

import type { Draft, Check, Variant } from '../types';
import Icon from './Icon.vue';
import TranslationPanel from './TranslationPanel.vue';
import FullPricing from './FullPricing.vue';
import RequiredAttributes from './RequiredAttributes.vue';
import VariantGallery from './VariantGallery.vue';
import ImageTranslator from './ImageTranslator.vue';
const props = defineProps<{ draft: Draft; workflowMode?: boolean }>();
const workflowManaged = ref(!!props.workflowMode);
if (!props.workflowMode)
  void api<any[]>('/workflows')
    .then((items) => {
      workflowManaged.value = items.some((item) => item.draftId === props.draft.id);
    })
    .catch(() => {});
const emit = defineEmits<{ close: [] }>();
const form = reactive<Draft>(JSON.parse(JSON.stringify(props.draft)));
const saved = ref(JSON.stringify(form));
const tab = ref('content');
const busy = ref(false);
const check = ref<Check | null>(null);
// Check results describe a saved revision, not subsequent edits in the form.
watch(()=>JSON.stringify(form),()=>{if(!busy.value)check.value=null;});
const preparation = ref<{filled:number;unresolved:{name:string;reason:string}[]} | null>(null);
const visibleIssues = computed(
  () => {
    const messages = new Set<string>();
    return (check.value?.issues ?? []).filter(issue => {
      if (issue.attributeId && check.value?.requiredAttributes?.some(a => a.id === issue.attributeId)) return false;
      const message = issue.message.replace(/^\S+ 缺少必填属性：/, '缺少必填属性：');
      if (messages.has(message)) return false;
      messages.add(message);
      return true;
    }).map(issue => ({...issue, message:issue.message.replace(/^\S+ 缺少必填属性：/, '缺少必填属性：')}));
  },
);
const store = computed(() => state.stores.find((x) => x.id === form.storeId));
const currencyNotice = ref('');
watch(() => store.value?.currency, currency => {
  if (!currency || currency === form.currency) return;
  const result = changeDraftCurrency(form, currency);
  Object.assign(form, result.draft);
  currencyNotice.value = result.error || `已按店铺合同币种 ${currency} 和已保存的目标利润率重新计算全部规格售价，保存后生效。`;
  check.value = null;
}, { immediate: true, flush: 'sync' });
const imageText = ref(form.images.join('\n'));
const imageUrls = computed(()=>imageText.value.split('\n').map(x=>x.trim()).filter(Boolean));
const exportingImages=ref(false);
async function downloadLocalImages(){
 if(exportingImages.value)return;exportingImages.value=true;
 await run(async()=>{
  const {exportLocalImages}=await import('../../../../packages/core/image-export.mjs');
  const bytes=await exportLocalImages([...imageUrls.value]);
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/zip'}));
  const link=document.createElement('a');link.href=url;link.download=`ozon-images-${form.id}.zip`;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 },'译图已下载，解压后可在 Ozon 卖家后台选择图片上传');
 exportingImages.value=false;
}
function replaceTranslatedImage(index:number,expected:string,url:string){
  const images=[...imageUrls.value];
  if(images[index]!==expected){ElMessage.warning('图片列表已改变，请重新选择图片');return;}
  images[index]=url;imageText.value=images.join('\n');check.value=null;
  ElMessage.success('图片已应用，点击保存草稿后生效');
}
const variantEditing = ref<Variant | null>(null);
function applyPricing(updated: Draft) {
  form.variants = updated.variants;
  form.pricingConfig = updated.pricingConfig;
  form.weight = updated.weight;
  form.depth = updated.depth;
  form.width = updated.width;
  form.height = updated.height;
  check.value = null;
}
function editVariant(v: Variant) {
  variantEditing.value = v;
}
const assisting = ref(false);
const translationStale = computed(
  () =>
    form.reviewTranslation &&
    (form.reviewTranslation.titleRu !== form.title ||
      form.reviewTranslation.descriptionRu !== form.description),
);
async function assist() {
  assisting.value = true;
  await run(async () => {
    const before = JSON.stringify([
      form.title,
      form.description,
      form.storeId,
      form.categoryId,
      form.typeId,
    ]);
    const result = await api('/drafts/' + form.id + '/assist', {
      revision: form.revision,
      storeId: form.storeId,
      title: form.title,
      description: form.description,
      contentOnly: true,
    });
    if (
      before !==
      JSON.stringify([form.title, form.description, form.storeId, form.categoryId, form.typeId])
    )
      throw new Error('生成期间你修改了文案或店铺类目，本次结果未覆盖修改，请重新生成。');
    form.title = result.title;
    form.description = result.description;
    form.reviewTranslation = result.reviewTranslation;
    ElMessage.success(result.message);
  });
  assisting.value = false;
}
async function defaultStock() {
  try {
    await ElMessageBox.confirm(
      '将本草稿全部规格的计划库存设置为 999？已手动修改的库存也会替换。',
      '批量设置库存',
      { confirmButtonText: '设为 999', cancelButtonText: '取消' },
    );
  } catch {
    return;
  }
  form.variants.forEach((v) => (v.stock = 999));
}
async function close() {
  if (JSON.stringify(form) !== saved.value || imageText.value !== form.images.join('\n')) {
    try {
      await ElMessageBox.confirm('尚有未保存内容，关闭后这些修改会丢失。', '离开编辑', {
        confirmButtonText: '放弃修改',
        cancelButtonText: '继续编辑',
        type: 'warning',
      });
    } catch {
      return;
    }
  }
  emit('close');
}
async function save() {
  form.images = imageText.value
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
  const result = await api<Draft>(`/drafts/${form.id}`, form);
  Object.assign(form, result);
  saved.value = JSON.stringify(form);
  check.value = null;
  await refresh();
}
async function saveAction() {
  if (busy.value) return;
  busy.value = true;
  await run(save, '草稿已保存');
  busy.value = false;
}
async function refreshStandards() {
  if(busy.value)return;busy.value=true;
  await run(async()=>{
    await save();
    const result=await api(`/drafts/${form.id}/prepare-publish`,{revision:form.revision,refreshStandards:true});
    Object.assign(form,result.draft);saved.value=JSON.stringify(form);preparation.value=result;check.value=null;
    await refresh();ElMessage.success('已按最新标准更新草稿，请核对匹配结果；未提交到平台');
  });busy.value=false;
}
async function validate() {
  if (busy.value) return;
  busy.value = true;
  await run(async () => {
    await save();
    const preparingInput = JSON.stringify(form);
    const preparingImages = imageText.value;
    const prepared = await api(`/drafts/${form.id}/prepare-publish`, {revision:form.revision,publishImages:true});
    if (JSON.stringify(form) !== preparingInput || imageText.value !== preparingImages)
      throw new Error('自动填写期间草稿有修改，请重新打开后核对，未提交发布。');
    Object.assign(form,prepared.draft);
    imageText.value=form.images.join('\n');
    saved.value = JSON.stringify(form);
    preparation.value = prepared;
    const validatedInput = JSON.stringify(form);
    const validatedImages = imageText.value;
    check.value = await api<Check>(`/drafts/${form.id}/validate`, {});
    if (JSON.stringify(form) !== validatedInput || imageText.value !== validatedImages)
      throw new Error('校验期间草稿已修改，请重新保存校验后发布。');
    if (check.value.valid) {
      if (workflowManaged.value) {
        ElMessage.success('校验通过，请返回工作流完成第二次审核');
        tab.value = 'check';
      } else {
        await api(`/drafts/${form.id}/publish`, {
          revision: check.value.revision,
          confirmed: true,
        });
        await refresh();
        emit('close');
        location.hash = 'jobs';
        ElMessage.success(store.value?.mode === 'demo' ? '演练任务已创建' : '发布任务已创建，正在提交到 Ozon');
      }
    } else tab.value = 'check';
  });
  busy.value = false;
}
function changeStore() {
  form.categoryId = 0;
  form.typeId = 0;
  form.attributes = [];
  form.variants.forEach((v) => (v.attributes = []));
  check.value = null;
}
async function upload(event: Event) {
  const files = (event.target as HTMLInputElement).files;
  if (!files) return;
  await run(async () => {
    for (const file of files) {
      if (file.size > 8 * 1024 * 1024) throw new Error('单张图片不能超过 8 MB');
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const result = await api('/media', { data });
      imageText.value += `${imageText.value ? '\n' : ''}${result.url}`;
    }
  }, '图片已保存到本地');
  (event.target as HTMLInputElement).value = '';
}
</script>
<template>
  <el-drawer
    :model-value="true"
    size="min(1100px, 96vw)"
    :before-close="close"
    class="editor-drawer"
    ><template #header
      ><div>
        <h2>
          编辑平台草稿 <span class="quiet-badge">v{{ form.revision }}</span>
        </h2>
        <small class="muted">{{ form.sourceTitle }}</small>
      </div></template
    >
    <div :inert="busy">
    <div class="editor-store">
      <el-select
        v-model="form.storeId"
        placeholder="选择目标店铺"
        style="width: 260px"
        @change="changeStore"
        ><el-option
          v-for="s in state.stores"
          :key="s.id"
          :value="s.id"
          :label="s.name" /></el-select
      ><el-tag :type="store?.mode === 'live' ? 'warning' : 'info'">{{
        store?.mode === 'live' ? '真实店铺' : '本地演练 / 未选店铺'
      }}</el-tag
      ><span class="muted">销售币种 {{ form.currency }}</span>
    </div>
    <el-alert v-if="currencyNotice" :title="currencyNotice" type="warning" :closable="false" class="mb" />
    <el-tabs v-model="tab"
      ><el-tab-pane label="商品内容" name="content"
        ><TranslationPanel :draft="form" />
        <div class="section-label">
          <span class="muted">可选：已配置 AI 模型时，可进一步整理俄语文案。</span
          ><el-button type="primary" :loading="assisting" @click="assist"
            >使用已配置 AI 整理文案</el-button
          >
        </div>
        <el-form label-position="top"
          ><el-form-item label="俄语标题" required
            ><el-input
              v-model="form.title"
              placeholder="填写适合 Ozon 的俄语商品标题" /></el-form-item
          ><el-form-item label="俄语商品描述" required
            ><el-input
              v-model="form.description"
              type="textarea"
              :rows="6"
              placeholder="描述材质、用途、规格和包装内容。可自动生成后手动修改。"
          /></el-form-item>
          <section
            v-if="form.reviewTranslation"
            class="panel mb"
            style="padding: 16px; background: #f4f8f5"
          >
            <b>中文对照 · 仅在编辑页显示，不发送至 Ozon</b>
            <el-alert
              v-if="translationStale"
              title="俄文已修改，下方是旧版中文对照，请重新生成后核对。"
              type="warning"
              :closable="false"
              class="mt"
            />
            <p>{{ form.reviewTranslation.title }}</p>
            <p class="preserve">{{ form.reviewTranslation.description }}</p>
          </section>
        </el-form>
        ></el-tab-pane
      >
      <el-tab-pane label="图片素材" name="images"
        ><div class="section-label">
          <div>
            <h3>商品图片</h3>
            <p class="muted">每行一个地址，第一张为主图。可上传已翻译的图片用于本地整理。</p>
          </div>
          <label class="file-button"
            ><Icon name="plus" :size="16" />上传本地图片<input
              hidden
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp"
              @change="upload"
          /></label>
        </div>
        <ImageTranslator :draft-id="form.id" :revision="form.revision" :images="imageUrls" :active="tab==='images'" :disabled="busy" :source-images="state.products.find(p=>p.id===form.product_id)?.images||[]" @replace="replaceTranslatedImage" />
        <el-button v-if="imageUrls.some(url=>url.startsWith('/media/'))" :loading="exportingImages" @click="downloadLocalImages">下载本地译图（Ozon 后台上传）</el-button>
        <el-input v-model="imageText" type="textarea" :rows="5" placeholder="https://…" /><el-alert
          title="点击保存、校验并发布时，会自动上传本地图片、验证公网副本并回填地址，再提交 Ozon。上传失败保留本地文件；成功后按设置清理未被其他记录引用的本地副本。"
          type="info"
          :closable="false"
          show-icon
          class="mt"
        />
        <div class="image-grid">
          <div v-for="(image, i) in imageText.split('\n').filter(Boolean)" :key="`${i}-${image}`">
            <img :src="image" alt="商品图片预览" referrerpolicy="no-referrer" /><small>{{
              i === 0 ? '主图' : `图片 ${i + 1}`
            }}</small>
          </div>
        </div></el-tab-pane
      >
      <el-tab-pane label="规格与定价" name="variants"
        ><div class="section-label">
          <b>规格与销售价格</b
          ><el-button
            v-if="!workflowManaged"
            link
            type="primary"
            @click="
              form.variants.push({
                sku: `SKU-${Date.now()}`,
                name: '',
                cost: 0,
                price: 0,
                stock: 999,
              })
            "
            >+ 添加规格</el-button
          >
        </div>
        <VariantGallery :draft="form" />
        <div class="panel mb" style="padding:16px"><label for="merge-group">同款合并编号</label><el-input id="merge-group" v-model="form.mergeGroup" maxlength="100" placeholder="留空：自动按同一来源商品合并"/><p class="muted">同一编号将颜色 / 款式和尺码归到同一商品页，SKU、售价及库存保持独立。</p><el-button :loading="busy" @click="refreshStandards">按最新标准重新填写尺码与颜色</el-button><p v-for="issue in preparation?.unresolved || []" :key="issue.name" class="muted">{{issue.name}}：{{issue.reason}}</p></div>
        <el-table :data="form.variants"
          ><el-table-column label="货号 SKU" min-width="180"
            ><template #default="{ row }"
              ><el-input
                v-model="row.sku"
                :disabled="workflowManaged" /></template></el-table-column
          ><el-table-column label="规格" min-width="120"
            ><template #default="{ row }"
              ><el-input v-model="row.name" /></template></el-table-column
          ><el-table-column label="采购价 ¥" width="120"
            ><template #default="{ row }"
              ><el-input-number
                v-model="row.cost"
                :min="0"
                :precision="2"
                :controls="false"
                style="width: 100%" /></template></el-table-column
          ><el-table-column :label="`售价 ${form.currency}`" width="125"
            ><template #default="{ row }"
              ><el-input-number
                v-model="row.price"
                :min="0"
                :precision="2"
                :controls="false"
                style="width: 100%" /></template></el-table-column
          ><el-table-column label="计划库存" width="110"
            ><template #default="{ row }"
              ><el-input-number
                v-model="row.stock"
                :min="0"
                :precision="0"
                :controls="false"
                style="width: 100%" /></template></el-table-column
          ><el-table-column label="规格信息" width="100"
            ><template #default="{ row }"
              ><el-button link type="primary" @click="editVariant(row)"
                >单独设置</el-button
              ></template
            ></el-table-column
          ><el-table-column width="70"
            ><template #default="{ $index }"
              ><el-button
                type="danger"
                link
                :disabled="form.variants.length < 2"
                @click="form.variants.splice($index, 1)"
                >移除</el-button
              ></template
            ></el-table-column
          ></el-table
        >
        <p class="muted">
          商品卡导入完成后，可在发布任务中选择仓库并单独确认库存。数量为 0 会清零，请仔细核对。
        </p>
        <el-button v-if="!workflowManaged" @click="defaultStock">全部计划库存设为 999</el-button>
        <p v-if="workflowManaged" class="muted">
          工作流 SKU 已绑定初审采购规格；更换货源或新增规格请建立新的工作流。
        </p>
        <FullPricing
          v-if="tab === 'variants'"
          :key="`${form.id}:${form.revision}`"
          :draft="form"
          :busy="busy"
          @apply="applyPricing"
        />
      </el-tab-pane>
      <el-tab-pane label="包装与物流" name="logistics"
        ><el-form label-position="top"
          ><div class="form-grid">
            <el-form-item label="包装重量 g" required
              ><el-input-number v-model="form.weight" :min="0" /></el-form-item
            ><el-form-item label="包装长 mm" required
              ><el-input-number v-model="form.depth" :min="0" /></el-form-item
            ><el-form-item label="包装宽 mm" required
              ><el-input-number v-model="form.width" :min="0" /></el-form-item
            ><el-form-item label="包装高 mm" required
              ><el-input-number v-model="form.height" :min="0" /></el-form-item
            ><el-form-item label="增值税率（按店铺实际要求选择）"
              ><el-select v-model="form.vat"
                ><el-option
                  v-for="v in ['0', '0.05', '0.07', '0.1', '0.2', '0.22']"
                  :key="v"
                  :value="v"
                  :label="`${Number(v) * 100}%`" /></el-select
            ></el-form-item></div
        ></el-form>
        <div class="notice-strip">
          <Icon name="box" /><span>请填写商品打包后的尺寸。1 cm = 10 mm，1 kg = 1,000 g。</span>
        </div></el-tab-pane
      >
      <el-tab-pane label="发布检查" name="check"
        ><div class="review-check">
          <el-checkbox v-model="form.sourceReviewed" :disabled="busy"
            >我已核对来源信息、全部规格、采购价与图片使用权</el-checkbox
          >
          <p class="muted">页面采集可能无法获取全部 SKU；请与货源页面逐项核对。</p>
        </div>
        <template v-if="check"
          ><p v-if="preparation" class="muted">已自动读取采集资料并匹配平台字典，本次填写 {{ preparation.filled }} 处规格信息。</p>
          <ul v-if="preparation?.unresolved.length" class="issue-list"><li v-for="item in preparation.unresolved" :key="item.name">{{ item.name }}：{{ item.reason }}</li></ul>
          <el-alert
            :title="
              check.valid
                ? '校验通过'
                : `尚未提交发布：还有 ${visibleIssues.length + (check.requiredAttributes?.length || 0)} 项需要处理`
            "
            :type="check.valid ? 'success' : 'warning'"
            :closable="false"
            show-icon
          />
          <ul v-if="visibleIssues.length" class="issue-list">
            <li v-for="(issue, i) in visibleIssues" :key="i">{{ issue.message }}</li>
          </ul>
          <details v-if="check.requiredAttributes?.length" class="mt"><summary>查看未匹配信息 / 自行修改</summary>
            <RequiredAttributes :draft="form" :fields="check.requiredAttributes" />
          </details>
          </template
        >
        <div v-else class="inline-empty">
          点击底部保存校验按钮，校验通过后执行对应操作。
        </div></el-tab-pane
      ></el-tabs
    >
    </div>
    <template #footer
      ><div class="editor-footer">
        <span class="muted">{{ workflowManaged ? '校验通过后返回工作流审核。' : store?.mode === 'live' ? '点击发布将提交到 Ozon；导入后在发布任务中确认仓库库存。' : '演示店铺仅执行本地演练。' }}</span>
        <div>
          <el-button :disabled="busy" @click="close">关闭</el-button
          ><el-button :loading="busy" @click="saveAction">保存草稿</el-button
          ><el-button type="primary" :loading="busy" @click="validate">{{ workflowManaged ? '保存并校验' : store?.mode === 'demo' ? '保存、校验并演练' : '保存、校验并发布' }}</el-button>
        </div>
      </div></template
    >
  </el-drawer>
  <el-dialog
    :model-value="!!variantEditing"
    title="单个规格的商品信息"
    width="620px"
    @close="variantEditing = null"
    ><template v-if="variantEditing"
      ><p class="muted">SKU：{{ variantEditing.sku }}。标题留空时沿用商品共用标题。</p>
      <el-form label-position="top"
        ><el-form-item label="此规格俄语标题（留空沿用共用标题）"
          ><el-input v-model="variantEditing.title" /></el-form-item
        ><el-form-item label="条形码（如平台要求）"
          ><el-input v-model="variantEditing.barcode" /></el-form-item
      ></el-form>
    </template>
    ><template #footer
      ><el-button type="primary" @click="variantEditing = null">完成，返回草稿</el-button></template
    ></el-dialog
  >
</template>
