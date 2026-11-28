<script setup lang="ts">
import {ref,onMounted} from 'vue';
import {api,run} from '../api';
type Row={input:string;output:string;chest:string;waist:string;hips:string};
type Standard={id:string;name:string;kind:string;gender:string;sourceKey:string;enabled:boolean;note:string;rows:Row[]};
const library=ref<{revision:number;items:Standard[]}>({revision:0,items:[]});
const selected=ref('');const busy=ref(false);const loaded=ref(false);
async function load(){await run(async()=>{library.value=await api('/standards');selected.value=library.value.items[0]?.id||'';loaded.value=true;});}
function add(){const id=crypto.randomUUID();library.value.items.push({id,name:'新标准',kind:'reference',gender:'',sourceKey:'',enabled:true,note:'',rows:[]});selected.value=id;}
function row(s:Standard){s.rows.push({input:'',output:'',chest:'',waist:'',hips:''});}
async function save(){busy.value=true;await run(async()=>{library.value=await api('/standards',library.value);},'标准库已保存；在草稿中重新填写可应用新标准');busy.value=false;}
onMounted(load);
</script>
<template>
  <div class="page-heading"><div><div class="eyebrow">PRODUCT REFERENCES</div><h1>标准库</h1><p>统一维护尺码、颜色及其他商品标准，自动填写时使用已启用的规则。</p></div><el-button :disabled="!loaded" @click="add">新增标准</el-button></div>
  <el-alert v-if="!loaded" title="正在读取标准库；读取失败时请刷新页面重试" :closable="false" />
  <div v-else class="standards-layout">
    <aside class="panel standards-list"><button v-for="s in library.items" :key="s.id" :class="{active:selected===s.id}" @click="selected=s.id"><b>{{s.name}}</b><small>{{({size:'尺码表',color:'颜色对应',reference:'参考标准'} as Record<string,string>)[s.kind]}} · {{s.enabled?'已启用':'已停用'}}</small></button></aside>
    <section v-for="s in library.items.filter(s=>s.id===selected)" :key="s.id" class="panel standards-editor">
      <el-form label-position="top"><div class="form-grid"><el-form-item label="标准名称"><el-input v-model="s.name" maxlength="100" /></el-form-item><el-form-item label="类型"><el-select v-model="s.kind"><el-option label="尺码表" value="size"/><el-option label="颜色对应" value="color"/><el-option label="参考标准" value="reference"/></el-select></el-form-item></div>
      <div class="form-grid"><el-form-item label="适用性别"><el-select v-model="s.gender"><el-option label="不限" value=""/><el-option label="女装" value="female"/><el-option label="男装" value="male"/></el-select></el-form-item><el-form-item label="限定来源商品编号（留空为通用）"><el-input v-model="s.sourceKey" placeholder="例如 798140092344" maxlength="100"/></el-form-item></div>
      <el-switch v-model="s.enabled" active-text="启用此标准"/><el-form-item label="说明 / 其他参考标准" class="mt"><el-input v-model="s.note" type="textarea" :rows="3" maxlength="10000"/></el-form-item></el-form>
      <p class="muted">尺码优先使用商品自身明确对照。重复尺码会保留为待确认；纯款号的颜色规则请限定来源商品，避免套用到其他商品。</p>
      <el-table :data="s.rows" max-height="560" empty-text="添加对应关系，或只填写上方参考说明。">
        <el-table-column :label="s.kind==='size'?'来源尺码 / INT':'来源名称'" min-width="110"><template #default="{row}"><el-input v-model="row.input" aria-label="来源值"/></template></el-table-column>
        <el-table-column :label="s.kind==='size'?'俄罗斯尺码 RU':'对应值 / 平台色名'" min-width="140"><template #default="{row}"><el-input v-model="row.output" aria-label="对应值"/></template></el-table-column>
        <template v-if="s.kind==='size'"><el-table-column v-for="col in [{key:'chest',label:'胸围 cm'},{key:'waist',label:'腰围 cm'},{key:'hips',label:'臀围 cm'}]" :key="col.key" :label="col.label" min-width="110"><template #default="{row}"><el-input v-model="row[col.key]" :aria-label="col.label"/></template></el-table-column></template>
        <el-table-column width="65"><template #default="{$index}"><el-button link type="danger" @click="s.rows.splice($index,1)">移除</el-button></template></el-table-column>
      </el-table><div class="actions mt"><el-button @click="row(s)">添加一行</el-button><el-button type="primary" :loading="busy" @click="save">保存标准库</el-button></div>
      <p class="muted">保存标准不会自动改动已上架商品。草稿重新填写并发布后才会更新平台。</p>
    </section>
  </div>
</template>
<style scoped>
.standards-layout{display:grid;grid-template-columns:210px minmax(0,1fr);gap:20px}.standards-list{padding:12px;align-self:start}.standards-list button{display:block;width:100%;border:0;background:transparent;padding:14px;text-align:left;border-radius:8px;cursor:pointer}.standards-list button.active{background:#e9f2ed;color:#17664f}.standards-list small{display:block;margin-top:6px;color:#72857a}.standards-editor{padding:22px;min-width:0}@media(max-width:900px){.standards-layout{grid-template-columns:1fr}}
</style>
