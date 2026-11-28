<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ElMessageBox } from 'element-plus';
import { api, state, date, run, refresh } from '../api';
import type { Draft } from '../types';
import Icon from '../components/Icon.vue';
import DraftEditor from '../components/DraftEditor.vue';
const search = ref('');
const recycle = ref(false);
const removing = ref('');
const selected = ref<Draft[]>([]);
const table = ref<{ clearSelection: () => void }>();
watch([search, recycle], () => table.value?.clearSelection());
const editing = ref<Draft | null>(null);
const rows = computed(() =>
  (recycle.value ? state.deletedDrafts : state.drafts).filter((x) =>
    `${x.title} ${x.sourceTitle}`.toLowerCase().includes(search.value.toLowerCase()),
  ),
);
function edit(d: Draft) {
  editing.value = JSON.parse(JSON.stringify(d));
}
async function remove(d: Draft) {
  try {
    await ElMessageBox.confirm(
      `将“${d.title || d.sourceTitle}”移入草稿回收站？可以恢复，货源资料和历史发布记录会保留。`,
      '删除平台草稿',
      { confirmButtonText: '移入回收站', cancelButtonText: '取消', type: 'warning' },
    );
  } catch { return; }
  removing.value = d.id;
  await run(async () => {
    await api(`/drafts/${d.id}/delete`, { revision: d.revision });
    await refresh();
  }, '草稿已移入回收站');
  removing.value = '';
}
async function restore(d: Draft) {
  removing.value = d.id;
  await run(async () => {
    await api(`/drafts/${d.id}/restore`, { revision: d.revision });
    await refresh();
  }, '草稿已恢复');
  removing.value = '';
}
async function removeSelected() {
  const items = selected.value.map(({ id, revision }) => ({ id, revision }));
  if (!items.length || removing.value) return;
  try {
    await ElMessageBox.confirm(
      `将选中的 ${items.length} 份草稿一起移入回收站？可以恢复，货源资料和历史发布记录保留。`,
      '批量删除平台草稿',
      { confirmButtonText: '删除所选草稿', cancelButtonText: '取消', type: 'warning' },
    );
  } catch { return; }
  removing.value = 'batch';
  await run(async () => {
    await api('/drafts/delete-batch', { items });
    table.value?.clearSelection();
    await refresh();
  }, `已将 ${items.length} 份草稿移入回收站`);
  removing.value = '';
}
</script>
<template>
  <div class="page-heading">
    <div>
      <div class="eyebrow">PREPARE FOR THE NEXT MARKET</div>
      <h1>平台草稿</h1>
      <p>把原始商品打磨成适合 Ozon 的商品卡。修改草稿不会改动货源资料。</p>
    </div>
    <span class="quiet-badge"><Icon name="shield" :size="17" />校验通过后提交发布</span>
  </div>
  <section class="panel">
    <div class="table-toolbar draft-toolbar">
      <el-switch v-model="recycle" active-text="回收站" inactive-text="全部草稿" />
      <span class="muted">{{ recycle ? state.deletedDrafts.length : state.drafts.length }} 件</span>
      <el-button v-if="!recycle" type="danger" plain :disabled="!selected.length || !!removing" @click="removeSelected">
        批量删除{{ selected.length ? `（${selected.length}）` : '' }}
      </el-button>
      <span class="grow" /><el-input
        v-model="search"
        placeholder="搜索原始标题或俄语标题"
        clearable
        style="width: 300px"
        ><template #prefix><Icon name="search" :size="17" /></template
      ></el-input>
    </div>
    <el-table ref="table" row-key="id" :data="rows" :empty-text="recycle ? '草稿回收站为空。' : '从商品资料库生成草稿，开始编辑。'"
      @selection-change="selected = $event"
      ><el-table-column v-if="!recycle" type="selection" width="48" :selectable="() => !removing" />
      <el-table-column label="商品" min-width="330"
        ><template #default="{ row }"
          ><div class="product-cell">
            <img
              v-if="row.images[0]"
              :src="row.images[0]"
              referrerpolicy="no-referrer"
              class="product-thumb"
              alt="商品图片"
            /><span v-else class="product-placeholder"><Icon name="box" /></span>
            <div>
              <button class="product-title" :disabled="recycle" @click="edit(row)">
                {{ row.title || row.sourceTitle }}</button
              ><small>{{ row.title ? row.sourceTitle : '俄语标题待填写' }}</small>
            </div>
          </div></template
        ></el-table-column
      ><el-table-column label="目标店铺" min-width="170"
        ><template #default="{ row }">{{
          state.stores.find((s) => s.id === row.storeId)?.name || '待选择店铺'
        }}</template></el-table-column
      ><el-table-column label="规格 / 币种" width="130"
        ><template #default="{ row }"
          >{{ row.variants.length }} 个 · {{ row.currency }}</template
        ></el-table-column
      ><el-table-column label="版本" width="80"
        ><template #default="{ row }">v{{ row.revision }}</template></el-table-column
      ><el-table-column label="更新时间" width="145"
        ><template #default="{ row }">{{ date(row.updated_at) }}</template></el-table-column
      ><el-table-column label="操作" width="190" fixed="right"
        ><template #default="{ row }"
          ><el-button v-if="!recycle" type="primary" link @click="edit(row)"
            >编辑与校验 <Icon name="arrow" :size="15" /></el-button>
          <el-button v-if="!recycle" type="danger" link :disabled="!!removing" @click="remove(row)">删除</el-button>
          <el-button v-else type="primary" link :disabled="!!removing" @click="restore(row)">恢复</el-button>
          </template></el-table-column
    ></el-table>
    <div class="table-footer">每次保存生成新版本；发布任务保留提交时的完整快照。</div>
  </section>
  <DraftEditor v-if="editing" :draft="editing" @close="editing = null" />
</template>
<style scoped>
.draft-toolbar {
  flex-wrap: wrap;
}
.draft-toolbar > .el-switch,
.draft-toolbar > .muted,
.draft-toolbar > .el-button {
  flex-shrink: 0;
  white-space: nowrap;
}
</style>
