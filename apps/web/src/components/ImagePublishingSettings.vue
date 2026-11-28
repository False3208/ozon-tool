<script setup lang="ts">
import {onMounted,reactive,ref} from 'vue';
import {api,run} from '../api';
const form=reactive({origin:'',token:'',cleanup:true,hasToken:false}),busy=ref(false),storage=ref<any>(null);
onMounted(()=>void api('/image-publishing/config').then(value=>Object.assign(form,value)).catch(()=>{}));
async function save(){if(busy.value)return;busy.value=true;await run(async()=>{Object.assign(form,await api('/image-publishing/config',form));form.token='';storage.value=await api('/image-publishing/test',{});},'图片自动上传已连接');busy.value=false;}
const gb=(bytes:number)=>(bytes/1024**3).toFixed(2);
</script>
<template><section class="panel mt" style="padding:20px">
 <h3>图片自动上传与空间管理</h3>
 <p class="muted">可选功能：连接自己的兼容图片服务，发布时自动上传本地译图，校验成功后回填地址。本机版不附带图片服务器；已有公开 HTTPS 图片无需此步骤。</p>
 <el-form label-position="top"><el-form-item label="图片服务地址"><el-input v-model="form.origin" placeholder="https://images.example.com" /></el-form-item>
 <el-form-item label="图片上传令牌"><el-input v-model="form.token" type="password" show-password :placeholder="form.hasToken?'已保存，留空保持':'填写图片服务的上传令牌'" /></el-form-item>
 <el-checkbox v-model="form.cleanup">上传校验成功并保存草稿后，清理未被其他记录引用的本地图片</el-checkbox>
 <p class="muted">上传失败或草稿冲突时不删除。本地原图、其他草稿、任务快照和备份引用的文件保留。</p>
 <el-button type="primary" :loading="busy" @click="save">保存并测试图片上传连接</el-button></el-form>
 <p v-if="storage" role="status">服务器图片空间：{{gb(storage.usedBytes)}} / {{gb(storage.maxBytes)}} GiB；还能上传 {{gb(storage.remainingBytes)}} GiB。磁盘空闲 {{gb(storage.freeDiskBytes)}} GiB，至少保留 {{gb(storage.reserveBytes)}} GiB。</p>
 <el-alert v-if="storage?.warning" type="warning" :closable="false" title="图片空间接近限制；达到上限将停止上传，已有图片仍可访问。" />
</section></template>
