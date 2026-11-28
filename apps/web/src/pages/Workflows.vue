<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { api, date, downloadProcurement, refresh, run, state, jobLabels } from '../api';
import type { Draft, Product } from '../types';
import DraftEditor from '../components/DraftEditor.vue';
type Candidate = {url: string; title: string; productId?: string; state: string; sourceSnapshot?: Product};
type Workflow = {id: string; name: string; requirements: string; referenceUrl: string; storeId: string; revision: number; status: string; candidates: Candidate[]; draftId?: string; jobId?: string; blocker?: {message: string; resumeState: string}; sourceApproval?: {snapshot: Product; variantSkus: string[]; procurementMappings: any[]}; selection?: {keywords: string; marketEvidence: string}; imageReview?: {processed: boolean; warnings?: string[]; results?: {originalUrl: string; originalLocalUrl?: string; processedUrl?: string; status: string}[]}; preparation?: {categoryNote?: string}; history: {at: string; action: string; message?: string}[]};
const labels: Record<string, string> = {queued: '待调度', selecting: 'Agent1 选品', sourcing: 'Agent2 找货与采集', awaiting_source_review: '等待第一次审核', preparing: '本地加工草稿', awaiting_final_review: '等待第二次审核', publishing: 'Agent3 发布中', completed: '商品卡处理完成', blocked: '需要处理', paused: '已暂停', cancelled: '已取消'};
const rows = ref<Workflow[]>([]), selectedId = ref(''), busy = ref(false), creating = ref(false), error = ref('');
const form = reactive({name: '', requirements: '', keywords: '', referenceUrl: '', storeId: '', maxCandidates: 3});
const selected = computed(() => rows.value.find((w) => w.id === selectedId.value));
const draft = computed(() => state.drafts.find((d) => d.id === selected.value?.draftId));
const job = computed(() => state.jobs.find((j) => j.id === selected.value?.jobId));
const chosenProduct = ref(''), chosenSkus = ref<string[]>([]), sourceConfirmed = ref(false), finalConfirmed = ref(false), imagesConfirmed = ref(false);
const editing = ref<Draft | null>(null);
const candidate = computed(() => selected.value?.candidates.find((c) => c.productId === chosenProduct.value));
const checks = ref<string[]>([]);
let timer: ReturnType<typeof setInterval>;
watch([() => selected.value?.id, () => selected.value?.revision, () => draft.value?.revision], () => {
  sourceConfirmed.value = false; finalConfirmed.value = false; imagesConfirmed.value = false; checks.value = [];
});
watch(chosenProduct, () => {chosenSkus.value = []; sourceConfirmed.value = false;});
async function load() {
  try { rows.value = await api<Workflow[]>('/workflows'); error.value = ''; }
  catch (e) { error.value = (e as Error).message; }
}
onMounted(() => {void load(); timer = setInterval(() => {if (document.visibilityState === 'visible') void load();}, 4000);});
onUnmounted(() => clearInterval(timer));
async function create() {
  busy.value = true;
  await run(async () => {
    const result = await api<Workflow>('/workflows', form);
    selectedId.value = result.id; creating.value = false;
    await load();
  }, '工作流已建立，服务将自动开始调度');
  busy.value = false;
}
async function action(name: string, extra = {}) {
  if (!selected.value) return;
  busy.value = true;
  await run(async () => {
    await api(`/workflows/${selected.value!.id}/${name}`, {revision: selected.value!.revision, ...extra});
    await refresh(); await load();
  });
  busy.value = false;
}
async function validate() {
  if (!draft.value) return;
  await run(async () => {
    const result = await api(`/drafts/${draft.value!.id}/validate`, {});
    checks.value = result.valid ? ['校验通过。请核对下面的草稿版本和图片，再勾选复审确认。'] : result.issues.map((i: any) => i.message);
  });
}
function edit() {if (draft.value) editing.value = JSON.parse(JSON.stringify(draft.value));}
async function closeEditor() {editing.value = null; await refresh(); await load();}
const role = (s: string) => ['queued', 'selecting'].includes(s) ? 'Agent1' : ['sourcing', 'awaiting_source_review'].includes(s) ? 'Agent2' : ['publishing', 'completed'].includes(s) ? 'Agent3' : '工作台';
const activeCount = computed(() => rows.value.filter((w) => !['completed', 'cancelled'].includes(w.status)).length);
</script>
<template>
  <div class="page-heading"><div><div class="eyebrow">FROM DISCOVERY TO YOUR STORE</div><h1>Agent 工作流</h1><p>选品、找货、准备与发布统一交接。两次审核由你完成，采购暂由你处理。</p></div>
    <div class="wf-actions"><el-button @click="run(downloadProcurement)">导出采购 Excel</el-button><el-button type="primary" @click="creating = true">新建工作流</el-button></div>
  </div>
  <el-alert v-if="error" :title="error" type="error" :closable="false" class="mb" />
  <div class="wf-roles"><div><b>01 · 选品</b><span>需求 → 搜索任务</span></div><div><b>02 · 找货</b><span>自动搜索 → 扩展采集 → 初审</span></div><div><b>准备与复审</b><span>本地模型 → 你确认商品卡</span></div><div><b>03 · 发布</b><span>批准版本 → 平台回执</span></div></div>
  <section class="panel wf-help"><b>运行准备</b><p>在 Edge 重新加载采集扩展，保存配对码并启用「Agent2 自动任务」。本地加工使用设置中的「本地 / 兼容模型」，未配置时保留草稿并提示处理。榜单参考链接只作证据记录，不代表已读取真实销量。</p><a href="#settings">打开设置与维护 →</a></section>
  <div class="wf-layout">
    <section class="panel wf-list"><div class="wf-list-heading"><b>工作流 · {{ activeCount }} 个进行中</b><el-button text @click="load">刷新</el-button></div>
      <p v-if="!rows.length" class="wf-empty">还没有工作流。添加选品需求，开始第一个商品的完整流程。</p>
      <button v-for="w in rows" :key="w.id" class="wf-row" :class="{active: selectedId === w.id}" @click="selectedId = w.id; chosenProduct = ''"><b>{{ w.name }}</b><span>{{ labels[w.status] || w.status }}</span><small>{{ role(w.status) }} · {{ w.candidates.length }} 个候选 · v{{ w.revision }}</small></button>
    </section>
    <section v-if="selected" class="panel wf-detail">
      <div class="wf-detail-heading"><div><h2>{{ selected.name }}</h2><el-tag :type="selected.status === 'blocked' ? 'warning' : 'info'">{{ labels[selected.status] }}</el-tag></div><div class="wf-actions"><el-button v-if="['paused','blocked'].includes(selected.status)" :loading="busy" @click="action('resume')">恢复</el-button><el-button v-else-if="!['completed','cancelled','publishing'].includes(selected.status)" :loading="busy" @click="action('pause')">暂停</el-button><el-button v-if="!['completed','cancelled','publishing'].includes(selected.status)" :loading="busy" @click="action('cancel')">取消</el-button></div></div>
      <p class="wf-requirements">{{ selected.requirements }}</p>
      <p v-if="selected.referenceUrl"><a :href="selected.referenceUrl" target="_blank" rel="noopener noreferrer">选品参考链接 ↗</a></p>
      <p v-if="selected.selection" class="wf-muted">搜索词：{{ selected.selection.keywords }}<br />{{ selected.selection.marketEvidence }}</p>
      <el-alert v-if="selected.blocker" :title="selected.blocker.message" type="warning" :closable="false" show-icon class="mb" />
      <el-alert v-if="selected.status === 'sourcing'" title="等待已启用的 Edge 扩展领取任务。遇到登录或验证，请从扩展打开最近任务页，完成后恢复工作流。" type="info" :closable="false" class="mb" />
      <template v-if="selected.candidates.length && !selected.sourceApproval">
        <h3>货源候选</h3><p class="wf-muted">搜索顺序仅作为候选顺序；请核对实物规格、材质、包装及采购价格。</p>
        <div v-for="c in selected.candidates" :key="c.url" class="wf-candidate">
          <img v-if="c.sourceSnapshot?.images[0]" :src="c.sourceSnapshot.images[0]" referrerpolicy="no-referrer" alt="货源商品" />
          <div><a :href="c.url" target="_blank" rel="noopener noreferrer">{{ c.sourceSnapshot?.title || c.title || c.url }}</a><p>{{ c.sourceSnapshot?.variants.length || 0 }} 个规格 · {{ c.state === 'captured' ? '已采集' : '等待采集' }}</p><el-button v-if="c.productId && selected.status === 'awaiting_source_review'" :type="chosenProduct === c.productId ? 'primary' : 'default'" @click="chosenProduct = c.productId!">选择此货源</el-button></div>
        </div>
      </template>
      <section v-if="selected.status === 'awaiting_source_review' && candidate?.sourceSnapshot" class="wf-review">
        <h3>第一次审核 · 货源与采购规格</h3>
        <p class="wf-requirements">{{ candidate.sourceSnapshot.description }}</p>
        <details v-if="candidate.sourceSnapshot.sourceAttributes?.length"><summary>查看来源属性（材质 / 尺寸 / 包装等）</summary><p v-for="(a,i) in candidate.sourceSnapshot.sourceAttributes" :key="i">{{ a.name }}：{{ a.value }}</p></details>
        <p v-for="warning in candidate.sourceSnapshot.warnings" :key="warning" class="wf-warning">{{ warning }}</p>
        <div class="wf-sku-list"><label v-for="v in candidate.sourceSnapshot.variants" :key="v.sku"><input v-model="chosenSkus" type="checkbox" :value="v.sku" @change="sourceConfirmed = false" /><span>{{ v.name }}<small>{{ v.sku }}</small></span><b>¥{{ v.cost }}</b></label></div>
        <p><el-checkbox v-model="sourceConfirmed">我已核对货源、采购价及所选规格，允许生成草稿</el-checkbox></p>
        <el-button type="primary" :loading="busy" :disabled="!sourceConfirmed || !chosenSkus.length" @click="action('review-source', {confirmed: sourceConfirmed, productId: chosenProduct, variantSkus: chosenSkus})">初审通过，准备草稿</el-button>
      </section>
      <section v-if="selected.sourceApproval" class="wf-approved"><h3>已审核采购映射</h3><p>{{ selected.sourceApproval.snapshot.title }}</p><div class="wf-mapping" v-for="m in selected.sourceApproval.procurementMappings" :key="m.salesSku"><code>{{ m.salesSku }}</code><span>→ {{ m.sourceVariant }}（{{ m.sourceSku }}） · ¥{{ m.cost }}</span></div></section>
      <section v-if="draft" class="wf-review"><div class="wf-detail-heading"><h3>商品卡草稿 · v{{ draft.revision }}</h3><el-button @click="edit">编辑草稿</el-button></div>
        <p><b>{{ draft.title || '俄语标题待准备' }}</b></p><p class="wf-requirements">{{ draft.description || '描述待准备' }}</p>
        <p>店铺：{{ state.stores.find(s => s.id === draft!.storeId)?.name || '未选择' }} · {{ draft.currency }} · {{ draft.variants.length }} 个销售 SKU</p>
        <p class="wf-muted">包装：{{ draft.depth }} × {{ draft.width }} × {{ draft.height }} mm / {{ draft.weight }} g。缺失项请在草稿编辑中补齐。</p>
        <div class="wf-sku-list"><div v-for="v in draft.variants" :key="v.sku"><code>{{ v.sku }}</code><span>售价 {{ v.price }} {{ draft.currency }} · 计划库存 {{ v.stock }}</span></div></div>
        <p v-if="selected.preparation?.categoryNote" class="wf-muted">{{ selected.preparation.categoryNote }}</p>
        <p class="wf-muted">图片仅做方向、格式和尺寸整理，原图保留；图片中的文字尚未自动翻译。请逐张核对外观与规格，必要时上传译图。真实发布需要平台可访问的 HTTPS 图片。</p>
        <p v-for="message in selected.imageReview?.warnings || []" :key="message" class="wf-warning">{{ message }}</p>
        <details v-if="selected.imageReview?.results?.length"><summary>查看图片处理记录与原图</summary><p v-for="image in selected.imageReview.results" :key="image.originalUrl"><a :href="image.originalLocalUrl || image.originalUrl" target="_blank" rel="noopener noreferrer">原图</a> · {{ {processed: '已规范化', reused: '复用已处理图', failed: '处理失败', skipped: '保留原图'}[image.status] || image.status }} <a v-if="image.processedUrl" :href="image.processedUrl" target="_blank" rel="noopener noreferrer">查看处理图</a></p></details>
        <div class="wf-images"><a v-for="url in draft.images" :key="url" :href="url" target="_blank" rel="noopener noreferrer"><img :src="url" alt="待审核商品图" referrerpolicy="no-referrer" /></a></div>
        <template v-if="selected.status === 'awaiting_final_review'">
          <h3>第二次审核 · 确认发布版本</h3><el-button @click="validate">检查发布必填项</el-button><p v-for="message in checks" :key="message" class="wf-warning">{{ message }}</p>
          <p><el-checkbox v-model="imagesConfirmed">我已逐张核对最终图片及图片中的文字</el-checkbox></p>
          <p><el-checkbox v-model="finalConfirmed">我已核对店铺、俄语文案、类目、销售 SKU、价格和计划库存</el-checkbox></p>
          <el-button type="primary" :loading="busy" :disabled="!imagesConfirmed || !finalConfirmed" @click="action('review-publish', {confirmed: finalConfirmed, imagesReviewed: imagesConfirmed, draftRevision: draft.revision})">{{ state.stores.find(s => s.id === draft!.storeId)?.mode === 'demo' ? '复审通过，开始演练' : '复审通过，发布到 Ozon' }}</el-button>
        </template>
      </section>
      <el-alert v-if="job" :title="`${jobLabels[job.status] || job.status}。商品卡处理完成不代表已开售，仓库库存仍需在发布任务中单独确认。`" type="info" :closable="false" class="mb" />
      <p v-if="job"><a href="#jobs">查看发布任务及库存确认 →</a></p>
      <details class="wf-history"><summary>操作记录 · {{ selected.history.length }}</summary><p v-for="(h,i) in selected.history.slice().reverse()" :key="i"><small>{{ date(h.at) }}</small> · {{ h.action }} {{ h.message }}</p></details>
    </section>
    <section v-else class="panel wf-empty">选择工作流，查看候选商品、审核和执行记录。</section>
  </div>
  <el-dialog v-model="creating" title="新建商品工作流" width="640px" :close-on-click-modal="false">
    <el-form label-position="top"><el-form-item label="工作流名称"><el-input v-model="form.name" placeholder="例如：桌面收纳首批选品" maxlength="100" /></el-form-item><el-form-item label="选品需求"><el-input v-model="form.requirements" type="textarea" :rows="3" placeholder="描述目标商品、材质、尺寸、采购预算和排除条件" maxlength="10000" /></el-form-item><el-form-item label="1688 搜索关键词"><el-input v-model="form.keywords" placeholder="建议填写简短中文词组，如 桌面 收纳盒" maxlength="200" /></el-form-item><el-form-item label="Ozon / 榜单参考链接（可选）"><el-input v-model="form.referenceUrl" placeholder="作为选品依据保存，不伪造榜单数据" /></el-form-item><el-form-item label="目标店铺"><el-select v-model="form.storeId" placeholder="选择店铺" style="width:100%"><el-option v-for="s in state.stores" :key="s.id" :label="`${s.name} · ${s.mode === 'demo' ? '演练' : '真实店铺'}`" :value="s.id" /></el-select></el-form-item><el-form-item label="候选货源数量"><el-input-number v-model="form.maxCandidates" :min="1" :max="5" /></el-form-item></el-form>
    <p class="wf-muted">创建后开始调度。扩展未启用时等待领取，不自动下单。</p><template #footer><el-button @click="creating = false">返回</el-button><el-button type="primary" :loading="busy" :disabled="!form.name.trim() || !form.requirements.trim() || !form.storeId" @click="create">建立并启动</el-button></template>
  </el-dialog>
  <DraftEditor v-if="editing" :draft="editing" workflow-mode @close="closeEditor" />
</template>
<style scoped>
.wf-actions{display:flex;gap:8px;flex-wrap:wrap}.wf-actions .el-button+.el-button{margin-left:0}.wf-roles{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:18px}.wf-roles>div{background:#eaf2ef;border:1px solid #d8e5df;border-radius:12px;padding:16px;display:flex;flex-direction:column;gap:8px}.wf-roles span,.wf-muted,.wf-history{color:#65726d;font-size:13px;line-height:1.7}.wf-help{padding:18px 22px;margin-bottom:18px}.wf-help p{font-size:13px;line-height:1.7;color:#65726d}.wf-layout{display:grid;grid-template-columns:280px minmax(0,1fr);gap:18px;align-items:start}.wf-list{overflow:hidden}.wf-list-heading{display:flex;justify-content:space-between;align-items:center;padding:12px 16px}.wf-row{display:flex;flex-direction:column;gap:9px;width:100%;text-align:left;border:0;border-top:1px solid #e8ede9;background:white;padding:18px;cursor:pointer;color:#243e33}.wf-row.active{background:#edf5ef;box-shadow:inset 3px 0 #3b7053}.wf-row small{color:#76847d}.wf-detail{padding:24px;min-width:0}.wf-detail h2{margin-top:0}.wf-detail h3{font-size:16px}.wf-detail-heading{display:flex;justify-content:space-between;gap:12px;align-items:center}.wf-requirements{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.7}.wf-candidate{display:flex;gap:14px;border-top:1px solid #e8ede9;padding:16px 0;overflow-wrap:anywhere}.wf-candidate img{width:80px;height:80px;object-fit:contain;border-radius:8px;background:#f6f8f5}.wf-candidate p{color:#76847d;font-size:13px}.wf-review,.wf-approved{border-top:1px solid #dce5df;padding:18px 0;margin-top:12px}.wf-sku-list{max-height:280px;overflow:auto}.wf-sku-list label,.wf-sku-list>div{display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid #edf0ec;font-size:13px;flex-wrap:wrap}.wf-sku-list small{display:block;color:#7a857f;margin-top:5px}.wf-sku-list b{margin-left:auto}.wf-mapping{display:flex;gap:10px;flex-wrap:wrap;padding:9px 0;font-size:13px;overflow-wrap:anywhere}.wf-warning{color:#996a20;font-size:13px;line-height:1.6}.wf-images{display:flex;gap:10px;flex-wrap:wrap}.wf-images img{width:90px;height:90px;object-fit:contain;border:1px solid #e2e9e3;border-radius:6px}.wf-empty{padding:30px;color:#718078;line-height:1.8}.wf-history{border-top:1px solid #e6ebe7;padding-top:15px}.wf-history summary{cursor:pointer}.wf-review :deep(.el-checkbox){height:auto;white-space:normal}.wf-review :deep(.el-checkbox__label){white-space:normal;line-height:1.7}code{overflow-wrap:anywhere}@media(max-width:1000px){.wf-layout{grid-template-columns:220px minmax(0,1fr)}.wf-roles{grid-template-columns:repeat(2,1fr)}}@media(max-width:700px){.wf-layout{grid-template-columns:1fr}.wf-list{max-height:260px;overflow:auto}.wf-detail{padding:16px}.wf-detail-heading{align-items:flex-start;flex-wrap:wrap}.wf-roles{gap:8px}.wf-roles>div{padding:12px}}
</style>
