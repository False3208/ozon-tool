<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api, state, run, refresh, date } from '../api';
import type { Product } from '../types';
import Icon from '../components/Icon.vue';
import {sourceQuality} from '../../../../packages/core/source-quality.mjs';
const quality=computed(()=>sourceQuality(detail.value));
const emit = defineEmits<{ navigate: [page: string] }>();
const search = ref('');
const source = ref('');
const recycle = ref(false);
async function remove(p: Product) {
  try {
    await ElMessageBox.confirm(
      `将“${p.title}”移入回收站？已有草稿和发布记录保留，可以恢复。`,
      '删除商品',
      { confirmButtonText: '移入回收站', cancelButtonText: '取消', type: 'warning' },
    );
  } catch {
    return;
  }
  await run(async () => {
    await api(`/products/${p.id}/delete`, { updatedAt: p.updated_at });
    await refresh();
  }, '商品已移入回收站');
}
async function restore(p: Product) {
  await run(async () => {
    await api(`/products/${p.id}/restore`, { updatedAt: p.updated_at });
    await refresh();
  }, '商品已恢复');
}
const dialog = ref(false);
const busy = ref(false);
const targetStore = ref('');
const detail = ref<Product | null>(null);
const form = reactive({
  title: '',
  url: '',
  source: 'manual',
  description: '',
  images: '',
  variants: [{ sku: 'SKU-001', name: '默认规格', cost: 0, stock: 0 }],
});
const filtered = computed(() =>
  (recycle.value ? state.deletedProducts : state.products).filter(
    (p) =>
      (!source.value || p.source === source.value) &&
      `${p.title} ${p.sourceKey}`.toLowerCase().includes(search.value.toLowerCase()),
  ),
);
async function save() {
  busy.value = true;
  await run(async () => {
    await api('/collect', {
      ...form,
      images: form.images
        .split('\n')
        .map((x) => x.trim())
        .filter(Boolean),
    });
    await refresh();
    dialog.value = false;
  }, '商品已保存');
  busy.value = false;
}
async function create(p: Product) {
  await run(async () => {
    await api('/drafts', { productId: p.id, storeId: targetStore.value });
    await refresh();
    emit('navigate', 'drafts');
  }, '已生成独立的平台草稿');
}
async function importFile(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;
  await run(async () => {
    const data = JSON.parse(await file.text());
    const list = Array.isArray(data) ? data : [data];
    if (list.length > 100) throw new Error('每次最多导入 100 件商品');
    let completed = 0;
    try {
      for (const p of list) {
        await api('/collect', p);
        completed++;
      }
    } finally {
      await refresh();
    }
    ElMessage.success(`成功导入 ${completed} 件商品`);
  });
  (event.target as HTMLInputElement).value = '';
}
function download(p: Product) {
  const a = document.createElement('a');
  const u = URL.createObjectURL(
    new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' }),
  );
  a.href = u;
  a.download = `product-${p.sourceKey}.json`;
  a.click();
  URL.revokeObjectURL(u);
}
</script>
<template>
  <div class="page-heading">
    <div>
      <div class="eyebrow">PRODUCT LIBRARY</div>
      <h1>把好货，收进自己的资料库</h1>
      <p>原始资料独立保存，同一商品可以生成多个店铺的草稿。</p>
    </div>
    <div class="actions">
      <label class="file-button"
        ><Icon name="download" :size="16" />导入 JSON<input
          type="file"
          accept="application/json,.json"
          @change="importFile"
          hidden /></label
      ><el-button type="primary" size="large" @click="dialog = true"
        ><Icon name="plus" :size="17" />添加商品</el-button
      >
    </div>
  </div>
  <div class="notice-strip">
    <Icon name="link" />
    <div>
      <b>在 1688 商品页发现好货？</b><span>配对 Edge 扩展，点击采集后核对规格，再发送到这里。</span>
    </div>
    <button class="text-link" @click="emit('navigate', 'settings')">
      配置采集扩展 <Icon name="arrow" :size="16" />
    </button>
  </div>
  <section class="panel">
    <div class="table-toolbar">
      <el-switch v-model="recycle" active-text="回收站" inactive-text="商品" />
      <el-input
        v-model="search"
        placeholder="搜索商品名称、来源编号"
        clearable
        style="max-width: 340px"
        ><template #prefix><Icon name="search" :size="17" /></template></el-input
      ><el-select v-model="source" placeholder="全部来源" clearable style="width: 150px"
        ><el-option label="1688" value="1688" /><el-option
          label="手动导入"
          value="manual" /></el-select
      ><span class="grow" /><span class="muted">共 {{ filtered.length }} 件商品</span>
    </div>
    <el-table
      :data="filtered"
      row-key="id"
      empty-text="还没有商品。可以通过扩展采集，或点击右上角添加商品。"
      ><el-table-column label="商品信息" min-width="340"
        ><template #default="{ row }"
          ><div class="product-cell">
            <img
              v-if="row.images[0]"
              :src="row.images[0]"
              referrerpolicy="no-referrer"
              class="product-thumb"
              alt="商品缩略图"
            /><span v-else class="product-placeholder"><Icon name="box" :size="24" /></span>
            <div>
              <button class="product-title" @click="detail = row">{{ row.title }}</button
              ><small>{{ row.variants.length }} 个规格 · {{ row.sourceKey }}</small>
            </div>
          </div></template
        ></el-table-column
      ><el-table-column label="来源" width="110"
        ><template #default="{ row }"
          ><span :class="['source-badge', row.source === '1688' ? 'orange' : '']">{{
            row.source === '1688' ? '1688' : '手动导入'
          }}</span></template
        ></el-table-column
      ><el-table-column label="采购价 / CNY" width="145"
        ><template #default="{ row }"
          >¥ {{ Math.min(...row.variants.map((v: any) => v.cost)).toFixed(2) }} 起</template
        ></el-table-column
      ><el-table-column label="更新时间" width="145"
        ><template #default="{ row }">{{ date(row.updated_at) }}</template></el-table-column
      ><el-table-column label="操作" width="225" fixed="right"
        ><template #default="{ row }"
          ><el-button v-if="!recycle" type="primary" link @click="create(row)">生成草稿</el-button
          ><el-button link @click="download(row)">导出</el-button>
          <el-button v-if="!recycle" link type="danger" @click="remove(row)">删除</el-button>
          <el-button v-else link type="primary" @click="restore(row)">恢复</el-button></template
        ></el-table-column
      ></el-table
    >
    <div class="table-footer">
      <span>采集结果需要人工核对，原始资料不会随着草稿修改。</span
      ><el-select
        v-model="targetStore"
        placeholder="生成草稿时选择店铺（可稍后设置）"
        clearable
        style="width: 300px"
        ><el-option v-for="s in state.stores" :key="s.id" :value="s.id" :label="s.name"
      /></el-select>
    </div>
  </section>
  <el-dialog v-model="dialog" title="添加来源商品" width="700px" :close-on-click-modal="false"
    ><el-form label-position="top"
      ><div class="form-grid">
        <el-form-item label="货源平台"
          ><el-select v-model="form.source"
            ><el-option label="手动导入" value="manual" /><el-option
              label="1688"
              value="1688" /></el-select></el-form-item
        ><el-form-item label="来源链接"
          ><el-input v-model="form.url" placeholder="https://detail.1688.com/offer/…html"
        /></el-form-item>
      </div>
      <el-form-item label="商品标题" required
        ><el-input v-model="form.title" maxlength="500" /></el-form-item
      ><el-form-item label="商品说明"
        ><el-input v-model="form.description" type="textarea" :rows="3" /></el-form-item
      ><el-form-item label="图片 HTTPS 地址（一行一张）"
        ><el-input v-model="form.images" type="textarea" :rows="3"
      /></el-form-item>
      <div class="section-label">
        <b>商品规格</b
        ><el-button
          link
          type="primary"
          @click="
            form.variants.push({
              sku: `SKU-${form.variants.length + 1}`,
              name: '',
              cost: 0,
              stock: 0,
            })
          "
          >+ 添加规格</el-button
        >
      </div>
      <div v-for="(v, i) in form.variants" :key="i" class="variant-entry">
        <el-input v-model="v.sku" placeholder="SKU" aria-label="SKU" /><el-input
          v-model="v.name"
          placeholder="规格名称"
          aria-label="规格名称"
        /><el-input-number
          v-model="v.cost"
          :min="0"
          :precision="2"
          :controls="false"
          aria-label="采购价"
        /><el-button
          link
          type="danger"
          :disabled="form.variants.length === 1"
          @click="form.variants.splice(i, 1)"
          >移除</el-button
        >
      </div>
      <p class="muted">最后一列为人民币采购价；库存与销售价格请在草稿中填写。</p></el-form
    ><template #footer
      ><el-button @click="dialog = false">取消</el-button
      ><el-button type="primary" :loading="busy" @click="save">保存到资料库</el-button></template
    ></el-dialog
  >
  <el-drawer :model-value="!!detail" title="来源商品资料" size="600px" @close="detail = null"
    ><template v-if="detail"
      ><h2>{{ detail.title }}</h2>
      <p class="muted">{{ detail.source }} · {{ detail.sourceKey }}</p>
      <h3>采集完整性检查</h3>
      <p>已采 {{quality.skuCount}} 个规格、{{quality.imageCount}} 张主图；{{quality.missingCosts}} 个规格缺采购价，{{quality.missingVariantImages}} 个规格缺专属图。</p>
      <p class="muted">没有缺项不等于已读取商家全部SKU。重新采集会更新来源资料，现有草稿和发布快照保持独立。</p>
      <el-table v-if="quality.issues.length" :data="quality.issues"><el-table-column prop="sku" label="规格"/><el-table-column prop="message" label="需要核对"/></el-table>
      <a
        v-if="detail.url"
        :href="/^https?:\/\//.test(detail.url) ? detail.url : undefined"
        target="_blank"
        rel="noreferrer"
        >查看来源商品 ↗</a
      >
      <div class="image-grid">
        <img
          v-for="src in detail.images"
          :key="src"
          :src="src"
          alt="来源商品图片"
          referrerpolicy="no-referrer"
        />
      </div>
      <el-alert
        v-for="warning in detail.warnings"
        :key="warning"
        :title="warning"
        type="warning"
        :closable="false"
        class="mb"
      />
      <p class="preserve">{{ detail.description }}</p>
      <el-alert
        v-if="detail.packaging"
        :title="`包装参考：${detail.packaging.length} × ${detail.packaging.width} × ${detail.packaging.height} mm，${detail.packaging.weight} g；生成新草稿时带入，发布前请复核。`"
        type="info"
        :closable="false"
        class="mb"
      />
      <el-table :data="detail.variants"
        ><el-table-column prop="sku" label="SKU" /><el-table-column
          prop="name"
          label="规格"
        /><el-table-column prop="cost" label="采购价 ¥" />
        <el-table-column label="供应商库存"
          ><template #default="{ row }">{{
            row.supplierStock ?? '未读取'
          }}</template></el-table-column
        >
      </el-table>
      <p class="muted">供应商库存仅供参考，计划上架库存需在草稿中单独设置。</p>
      <template v-if="detail.detailImages?.length"
        ><h3>商品详情图 · {{ detail.detailImages.length }} 张</h3>
        <div class="image-grid">
          <img
            v-for="src in detail.detailImages"
            :key="src"
            :src="src"
            loading="lazy"
            alt="商品详情图"
            referrerpolicy="no-referrer"
          /></div
      ></template> </template
  ></el-drawer>
</template>
