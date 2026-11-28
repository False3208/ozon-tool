<script setup lang="ts">
import { computed, ref } from 'vue';
import { api, state, run, refresh, date, jobLabels, jobTone } from '../api';
import type { Job } from '../types';
import Icon from '../components/Icon.vue';
import { publicationIssues } from '../../../../packages/core/publish-feedback.mjs';
import { ElMessage } from 'element-plus';
const status = ref('');
const saleLabels:Record<string,string>={selling:'平台确认在售',blocked:'有阻碍项',update_rejected:'旧商品在售，本次更新未通过',unknown:'尚不能确认',missing:'平台未查到'};
async function checkSale(j:Job){
  busy.value=j.id;
  await run(async()=>{await api(`/jobs/${j.id}/sale-status`,{});await refresh();detail.value=state.jobs.find(x=>x.id===j.id)||null;});
  busy.value='';
}
function editStoreCurrency() { detail.value = null; location.hash = 'stores'; }
const detail = ref<Job | null>(null);
const busy = ref('');
const stockJob = ref<Job | null>(null);
const warehouseOptions = ref<any[]>([]);
const warehouseId = ref<number>();
const stockConfirmed = ref(false);
const stockBusy = ref(false);
const reconcileTarget = ref('product');
const reconcileJob = ref<Job | null>(null);
const reconcileOutcome = ref('');
const reconcileNote = ref('');
const reconcileConfirmed = ref(false);
const reconcileBusy = ref(false);
function openReconcile(j: Job) {
  reconcileJob.value = j;
  reconcileTarget.value = j.status === 'uncertain' ? 'product' : 'inventory';
  reconcileOutcome.value = '';
  reconcileNote.value = '';
  reconcileConfirmed.value = false;
}
async function submitReconcile() {
  if (!reconcileJob.value) return;
  reconcileBusy.value = true;
  await run(async () => {
    await api(`/jobs/${reconcileJob.value!.id}/reconcile`, {
      target: reconcileTarget.value,
      outcome: reconcileOutcome.value,
      note: reconcileNote.value,
      confirmed: reconcileConfirmed.value,
      expectedUpdatedAt: reconcileJob.value!.updated_at,
    });
    reconcileJob.value = null;
    detail.value = null;
    await refresh();
  }, '核对结果已记录，没有向平台发送商品或库存');
  reconcileBusy.value = false;
}
const stockLabels: Record<string, string> = {
  submitting: '库存提交中',
  simulated: '库存演练完成',
  updated: '库存已更新',
  failed: '库存提交失败',
  uncertain: '库存结果待核对',
  needs_review: '库存回执需核对',
  verified: '人工核实库存已更新',
};
async function openStocks(j: Job) {
  await run(async () => {
    warehouseOptions.value = (await api(`/stores/${j.store_id}/warehouses`, {})).result || [];
    warehouseId.value = undefined;
    stockConfirmed.value = false;
    stockJob.value = j;
  });
}
async function submitStocks() {
  if (!stockJob.value) return;
  stockBusy.value = true;
  await run(async () => {
    const result = await api(`/jobs/${stockJob.value!.id}/stocks`, {
      warehouseId: warehouseId.value,
      confirmed: stockConfirmed.value,
    });
    await refresh();
    stockJob.value = null;
    ElMessage({
      message: stockLabels[result.status] || '请查看库存提交回执',
      type: ['simulated', 'updated'].includes(result.status) ? 'success' : 'warning',
    });
  });
  stockBusy.value = false;
}
const rows = computed(() => state.jobs.filter((x) => !status.value || x.status === status.value));
async function sync(j: Job) {
  busy.value = j.id;
  await run(async () => {
    await api(`/jobs/${j.id}/refresh`, {});
    await refresh();
  }, '平台结果已更新');
  busy.value = '';
}
</script>
<template>
  <div class="page-heading">
    <div>
      <div class="eyebrow">EVERY SUBMISSION, TRACEABLE</div>
      <h1>发布任务</h1>
      <p>每次提交都有独立快照，平台接收、商品导入和最终可售分别确认。</p>
    </div>
    <el-button @click="refresh"><Icon name="refresh" :size="16" />刷新列表</el-button>
  </div>
  <div class="notice-strip">
    <Icon name="shield" /><span
      >商品卡导入完成后，可单独确认仓库库存。库存更新成功仍不等于已开售，最终状态请在 Ozon
      核对。</span
    >
  </div>
  <section class="panel">
    <div class="table-toolbar">
      <el-select v-model="status" clearable placeholder="全部状态" style="width: 200px"
        ><el-option
          v-for="(label, key) in jobLabels"
          :key="key"
          :label="label"
          :value="key" /></el-select
      ><span class="grow" /><span class="muted">共 {{ rows.length }} 个任务</span>
    </div>
    <el-table :data="rows" empty-text="完成草稿校验并确认后，发布任务会显示在这里。"
      ><el-table-column label="商品 / 任务" min-width="300"
        ><template #default="{ row }"
          ><b>{{ row.snapshot.title || row.snapshot.sourceTitle }}</b
          ><small class="block muted"
            >{{ row.id.slice(0, 8) }} · 草稿 v{{ row.revision }} ·
            {{ row.snapshot.variants.length }} 个规格</small
          ><small v-for="issue in publicationIssues(row)" :key="issue.code + issue.message" class="block" style="color: #a74720; margin-top: 8px">{{ issue.skus.length }} 个规格：{{ issue.message }}</small></template
        ></el-table-column
      ><el-table-column label="店铺" min-width="150"
        ><template #default="{ row }">{{
          state.stores.find((s) => s.id === row.store_id)?.name
        }}</template></el-table-column
      ><el-table-column label="模式" width="100"
        ><template #default="{ row }"
          ><span class="source-badge">{{
            row.mode === 'demo' ? '本地演练' : '真实提交'
          }}</span></template
        ></el-table-column
      ><el-table-column label="状态" width="140"
        ><template #default="{ row }"
          ><el-tag :type="jobTone(row.status)">{{ jobLabels[row.status] }}</el-tag
          ><small v-if="row.result?.inventory" class="block muted">{{
            stockLabels[row.result.inventory.status]
          }}</small></template
        ></el-table-column
      ><el-table-column label="更新时间" width="145"
        ><template #default="{ row }">{{ date(row.updated_at) }}</template></el-table-column
      ><el-table-column label="操作" width="180"
        ><template #default="{ row }"
          ><el-button link type="primary" @click="detail = row">详情</el-button
          ><el-button
            v-if="
              ['imported', 'simulated', 'verified'].includes(row.status) &&
              (!row.result?.inventory || row.result.inventory.status === 'failed')
            "
            link
            type="primary"
            @click="openStocks(row)"
            >确认库存</el-button
          ><el-button
            v-if="
              row.status === 'uncertain' ||
              ['uncertain', 'needs_review'].includes(row.result?.inventory?.status)
            "
            link
            type="warning"
            @click="openReconcile(row)"
            >记录核对结果</el-button
          ><el-button
            v-if="row.remote_id && !['verified', 'closed'].includes(row.status)"
            link
            :loading="busy === row.id"
            @click="sync(row)"
            >查询平台结果</el-button
          ></template
        ></el-table-column
      ></el-table
    >
  </section>
  <el-drawer :model-value="!!detail" title="任务详情" size="650px" @close="detail = null"
    ><template v-if="detail"
      ><el-tag :type="jobTone(detail.status)">{{ jobLabels[detail.status] }}</el-tag>
      <h2>{{ detail.snapshot.title }}</h2>
      <dl class="review-summary">
        <dt>创建时间</dt>
        <dd>{{ date(detail.created_at) }}</dd>
        <dt>目标店铺</dt>
        <dd>{{ state.stores.find((s) => s.id === detail?.store_id)?.name }}</dd>
        <dt>平台任务编号</dt>
        <dd>{{ detail.remote_id || '尚未获得' }}</dd>
      </dl>
      <el-alert
        v-if="detail.status === 'uncertain'"
        title="结果未知，请先到 Ozon 后台核对该 SKU。不要直接再次提交。"
        type="warning"
        :closable="false"
      />
      <h3>处理结果</h3>
      <el-button v-if="detail.mode==='live' && ['submitted','imported','verified','failed'].includes(detail.status)" :loading="busy===detail.id" @click="checkSale(detail)">检查平台可售状态</el-button>
      <section v-if="detail.result?.saleAudit" class="mt">
        <p>平台确认在售 {{detail.result.saleAudit.selling}} / {{detail.result.saleAudit.total}} 个规格 · {{date(detail.result.saleAudit.checkedAt)}}</p>
        <p class="muted">这是平台当前商品状态，不代表本次修改已经应用，也不保证每个收货地址均可下单。</p>
        <el-table :data="detail.result.saleAudit.rows"><el-table-column prop="sku" label="SKU"/><el-table-column label="状态"><template #default="{row}">{{saleLabels[row.state]}}</template></el-table-column><el-table-column label="原因"><template #default="{row}">{{row.reasons.join('；')}}</template></el-table-column></el-table>
      </section>
      <el-alert v-for="issue in publicationIssues(detail)" :key="issue.code + issue.message" :title="`${issue.skus.length} 个规格：${issue.message}`" type="error" :closable="false" class="mb" />
      <el-button v-if="publicationIssues(detail).some(issue => issue.code === 'currency_differs_from_contract')" class="mb" @click="editStoreCurrency">修改店铺合同币种</el-button>
      <pre class="code-block">{{ JSON.stringify(detail.result, null, 2) || '等待执行' }}</pre>
      <h3>提交时的商品快照</h3>
      <pre class="code-block">{{ JSON.stringify(detail.snapshot, (key, value) => ['reviewTranslation', 'localizedContent', 'pricingConfig'].includes(key) ? undefined : value, 2) }}</pre>
    </template></el-drawer
  >
  <el-dialog
    :model-value="!!stockJob"
    :title="stockJob?.mode === 'demo' ? '确认库存演练' : '确认更新 Ozon 仓库库存'"
    width="620px"
    :close-on-click-modal="false"
    @close="stockJob = null"
    ><template v-if="stockJob"
      ><el-alert
        :title="
          stockJob.mode === 'demo'
            ? '仅本地演练，不改变平台库存。'
            : '将按本次发布快照的计划库存覆盖所选仓库中这些 SKU 的库存，数量为 0 会清零。'
        "
        :type="stockJob.mode === 'demo' ? 'info' : 'warning'"
        :closable="false"
        show-icon
      /><el-form label-position="top" class="mt"
        ><el-form-item label="目标仓库" required
          ><el-select v-model="warehouseId" placeholder="选择这家店铺的仓库"
            ><el-option
              v-for="w in warehouseOptions"
              :key="w.warehouse_id"
              :value="Number(w.warehouse_id)"
              :label="w.name" /></el-select></el-form-item></el-form
      ><el-table :data="stockJob.snapshot.variants"
        ><el-table-column prop="sku" label="SKU" /><el-table-column
          prop="stock"
          label="将设置的库存数量" /></el-table
      ><el-checkbox v-model="stockConfirmed" class="mt"
        >我已核对店铺、仓库及全部 SKU 的库存数量</el-checkbox
      ></template
    ><template #footer
      ><el-button @click="stockJob = null">取消</el-button
      ><el-button
        type="primary"
        :disabled="!stockConfirmed || !warehouseId"
        :loading="stockBusy"
        @click="submitStocks"
        >{{ stockJob?.mode === 'demo' ? '开始库存演练' : '确认更新库存' }}</el-button
      ></template
    ></el-dialog
  >
  <el-dialog
    :model-value="!!reconcileJob"
    title="记录人工核对结果"
    width="650px"
    :close-on-click-modal="false"
    :close-on-press-escape="!reconcileBusy"
    :show-close="!reconcileBusy"
    @close="reconcileJob = null"
  >
    <template v-if="reconcileJob">
      <el-alert
        title="请先在 Ozon 后台逐项核对。这里只保存你的判断，不会重新提交。部分成功或仍不确定时，请取消并保留待核对状态。"
        type="warning"
        :closable="false"
      />
      <dl class="review-summary">
        <dt>店铺</dt>
        <dd>{{ state.stores.find((s) => s.id === reconcileJob?.store_id)?.name }}</dd>
        <dt>核对范围</dt>
        <dd>
          {{
            reconcileTarget === 'product'
              ? '全部商品规格'
              : `仓库：${reconcileJob.result?.inventory?.warehouseName || reconcileJob.result?.inventory?.warehouseId}`
          }}
        </dd>
      </dl>
      <el-table :data="reconcileJob.snapshot.variants"
        ><el-table-column prop="sku" label="SKU" /><el-table-column
          v-if="reconcileTarget === 'inventory'"
          prop="stock"
          label="原计划库存"
      /></el-table>
      <el-form label-position="top" class="mt">
        <el-form-item label="核对结论" required>
          <el-radio-group v-model="reconcileOutcome">
            <template v-if="reconcileTarget === 'product'">
              <el-radio value="imported">全部 SKU 已导入</el-radio>
              <el-radio value="not_received">确认平台未接收本次提交</el-radio>
            </template>
            <template v-else>
              <el-radio value="updated">全部 SKU 库存已按计划更新</el-radio>
              <el-radio value="not_applied">确认本次库存操作完全未生效</el-radio>
            </template>
          </el-radio-group>
        </el-form-item>
        <p v-if="reconcileOutcome === 'not_received'" class="muted">
          关闭旧任务；如需再次提交，请保存草稿新版本并重新确认。
        </p>
        <p v-if="reconcileOutcome === 'not_applied'" class="muted">
          恢复库存确认入口；再次提交仍须确认仓库与数量。原回执与核对记录会保留。
        </p>
        <el-form-item label="核对依据" required
          ><el-input
            v-model="reconcileNote"
            type="textarea"
            :rows="3"
            maxlength="2000"
            show-word-limit
            placeholder="填写核对时间、SKU 与平台记录等依据（至少 10 字），不要填写密钥"
        /></el-form-item>
      </el-form>
      <el-checkbox v-model="reconcileConfirmed">我已在平台核对全部 SKU，并确认上述结论</el-checkbox>
    </template>
    <template #footer
      ><el-button :disabled="reconcileBusy" @click="reconcileJob = null">取消</el-button
      ><el-button
        type="primary"
        :loading="reconcileBusy"
        :disabled="!reconcileConfirmed || !reconcileOutcome || reconcileNote.trim().length < 10"
        @click="submitReconcile"
        >保存核对记录</el-button
      ></template
    >
  </el-dialog>
</template>
