<script setup lang="ts">
import {computed,ref} from 'vue';
import type {Draft,Variant} from '../types';
const props=defineProps<{draft:Draft}>();const choice=ref('');const sizeChoice=ref('');
const styleName=(v:Variant)=>v.name.split(' / ')[0]||v.name;
const groups=computed(()=>[...new Map(props.draft.variants.map(v=>[styleName(v),{name:styleName(v),image:v.image}])).values()]);
const selected=computed(()=>groups.value.find(g=>g.name===choice.value)||groups.value[0]);
const variants=computed(()=>props.draft.variants.filter(v=>styleName(v)===selected.value?.name));
const active=computed(()=>variants.value.find(v=>v.sku===sizeChoice.value)||variants.value[0]);
const attr=(v:Variant|undefined,id:number)=>[...(props.draft.attributes||[]),...(v?.attributes||[])].reverse().find(a=>a.id===id)?.values.map(v=>v.value).join('、')||'待匹配';
</script>
<template><section v-if="selected" class="variant-gallery panel mb">
  <div class="variant-photo"><img v-if="active?.image || draft.images[0]" :src="active?.image || draft.images[0]" :alt="selected.name"/><span v-else>暂无款式图片</span></div>
  <div class="variant-options"><h3>款式与尺码</h3><p class="muted">保留 1688 原款式名称；每个款式使用自己的图片，上架时作为该规格首图。</p><p>款式：{{selected.name}}</p>
    <div class="style-options"><button v-for="g in groups" :key="g.name" :class="{active:g.name===selected.name}" @click="choice=g.name;sizeChoice=''" type="button"><img v-if="g.image" :src="g.image" alt=""/><span>{{g.name}}</span></button></div>
    <div class="size-options mt"><el-button v-for="v in variants" :key="v.sku" :type="active?.sku===v.sku?'primary':'default'" @click="sizeChoice=v.sku">{{v.name.split(' / ').slice(1).join(' / ')||v.name}}</el-button></div>
    <p>俄罗斯尺码：{{attr(active,4295)}} · 平台基础色：{{attr(active,10096)}}</p><p class="muted">售价 {{active?.price || '—'}} {{draft.currency}} · 计划库存 {{active?.stock}}</p>
  </div></section></template>
<style scoped>
.variant-gallery{padding:18px;display:grid;grid-template-columns:minmax(160px,32%) minmax(0,1fr);gap:22px}.variant-photo{background:#f7f8f6;display:flex;align-items:center;justify-content:center;min-height:240px;border-radius:10px}.variant-photo img{width:100%;max-height:380px;object-fit:contain}.style-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.style-options button{display:flex;align-items:center;gap:7px;padding:6px;background:white;border:1px solid #dce6df;border-radius:8px;text-align:left;cursor:pointer;color:inherit}.style-options button.active{border:2px solid #247862}.style-options img{width:44px;height:52px;object-fit:contain}.size-options{display:flex;flex-wrap:wrap;gap:6px}.size-options .el-button{margin:0}@media(max-width:700px){.variant-gallery{grid-template-columns:1fr}}
</style>
