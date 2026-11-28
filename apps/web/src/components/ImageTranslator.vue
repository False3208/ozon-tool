<script setup lang="ts">
import {computed,onMounted,onBeforeUnmount,ref,watch,nextTick} from 'vue';
import {api} from '../api';
import {translateImageBatch} from '../../../../packages/core/image-translation-batch.mjs';
type Region={id:string;source:string;target:string;x:number;y:number;width:number;height:number;background:string;color:string};
type Result={id:string;sourceUrl:string;originalUrl:string;previewUrl?:string;width:number;height:number;regions:Region[]};
const props=defineProps<{draftId:string;revision:number;images:string[];sourceImages?:string[];active?:boolean;disabled?:boolean}>();
const emit=defineEmits<{replace:[index:number,expected:string,url:string]}>();
const selected=ref(0),opened=ref(false),busy=ref(false),error=ref(''),stage=ref('');
const result=ref<Result|null>(null),history=ref<Result[]>([]),requestImage=ref(''),requestRevision=ref(0),requestIndex=ref(0),previewSignature=ref('');
const selectedUrl=computed(()=>props.images[selected.value]||'');
const original=computed(()=>history.value.find(h=>h.previewUrl===selectedUrl.value));
const signature=()=>JSON.stringify(result.value?.regions);
const previewValid=computed(()=>!!result.value?.previewUrl&&previewSignature.value===signature());
const endpoint=(action:string)=>`/drafts/${props.draftId}/image-translation/${action}`;
async function loadHistory(){try{history.value=await api(endpoint('history'),{});}catch{history.value=[];}}
const autoEnabled=ref(true),autoBusy=ref(false),autoStage=ref(''),completed=ref(0),skipped=ref(0);
const failures=ref<{index:number;source:string;message:string}[]>([]);
const attempted=new Set<string>();
let mounted=false,alive=true,runGeneration=0;
const itemKey=(index:number,url:string)=>`${index}:${url}`;
const locked=computed(()=>busy.value||autoBusy.value||props.disabled);
onMounted(async()=>{await loadHistory();mounted=true;void runAuto();});
onBeforeUnmount(()=>{alive=false;runGeneration++;});
watch(()=>[props.active,props.disabled,props.revision,props.draftId,props.images.join('\n'),autoEnabled.value],()=>{
 if(!props.active||props.disabled||!autoEnabled.value)runGeneration++;
 else void runAuto();
},{flush:'post'});
async function runAuto(){
 if(!mounted||!alive||!props.active||props.disabled||!autoEnabled.value||autoBusy.value||busy.value||opened.value)return;
 if(!props.images.some((url,index)=>!attempted.has(itemKey(index,url))))return;
 autoBusy.value=true;const generation=++runGeneration,id=props.draftId,revision=props.revision,images=[...props.images];
 try{
  await translateImageBatch({images,history:history.value,
   shouldSkip:(index:number,url:string)=>attempted.has(itemKey(index,url)),
   isCurrent:(index:number,url:string)=>alive&&autoEnabled.value&&props.active&&!props.disabled&&generation===runGeneration&&props.draftId===id&&props.revision===revision&&props.images[index]===url,
   request:(action:string,data:any)=>api(`/drafts/${id}/image-translation/${action}`,{...data,revision}),
   onProgress:(index:number,total:number)=>{autoStage.value=`正在自动翻译图片 ${index+1} / ${total}…`;},
   onResult:async(r:any)=>{
    attempted.add(itemKey(r.index,r.source));
    if(r.status==='translated'){attempted.add(itemKey(r.index,r.url));emit('replace',r.index,r.source,r.url);completed.value++;await nextTick();}
    else if(r.status==='failed')failures.value.push({index:r.index,source:r.source,message:r.message});
    else skipped.value++;
   },
  });
 }finally{autoBusy.value=false;autoStage.value='';if(alive){await loadHistory();void runAuto();}}
}
function retryFailed(){for(const f of failures.value)attempted.delete(itemKey(f.index,f.source));failures.value=[];autoEnabled.value=true;void runAuto();}
function restoreSource(url:string){attempted.add(itemKey(selected.value,url));emit('replace',selected.value,selectedUrl.value,url);}
function assertCurrent(){if(props.revision!==requestRevision.value||props.images[requestIndex.value]!==requestImage.value)throw Error('草稿或图片已改变，请关闭预览后重新生成。');}
async function perform(action:()=>Promise<void>){if(busy.value)return;busy.value=true;error.value='';try{await action();}catch(e){error.value=(e as Error).message;}finally{busy.value=false;stage.value='';}}
async function translate(force=false){
 if(!result.value?.regions.length)return;
 assertCurrent();stage.value='正在由本地模型翻译…';
 const data=await api<Result>(endpoint('translate'),{revision:requestRevision.value,id:result.value.id,regions:result.value.regions,force});
 assertCurrent();result.value=data;previewSignature.value='';
}
async function render(){
 if(!result.value)return;assertCurrent();stage.value='正在生成俄文图片…';
 const data=await api<Result>(endpoint('render'),{revision:requestRevision.value,id:result.value.id,regions:result.value.regions});
 assertCurrent();result.value=data;previewSignature.value=signature();await loadHistory();
}
async function start(){
 if(!selectedUrl.value)return;opened.value=true;result.value=null;previewSignature.value='';
 requestImage.value=selectedUrl.value;requestIndex.value=selected.value;requestRevision.value=props.revision;
 await perform(async()=>{
  stage.value='正在识别图片中文…';
  const data=await api<Result>(endpoint('analyze'),{revision:requestRevision.value,url:original.value?.sourceUrl||requestImage.value});
  assertCurrent();result.value=data;
  if(!data.regions.length){error.value='未识别到中文。请检查原图；有漏字可添加文字区域。';return;}
  await translate();await render();
 });
}
function addRegion(){if(result.value)result.value.regions.push({id:crypto.randomUUID(),source:'',target:'',x:10,y:10,width:Math.min(250,result.value.width-10),height:Math.min(80,result.value.height-10),background:'#ffffff',color:'#202020'});}
function apply(){try{assertCurrent();if(!previewValid.value)return;emit('replace',requestIndex.value,requestImage.value,result.value!.previewUrl!);opened.value=false;}catch(e){error.value=(e as Error).message;}}
function restore(){if(original.value)restoreSource(original.value.sourceUrl);}
</script>

<template>
 <section class="image-translator panel mb">
  <b>图片文字 · 本地译成俄文</b>
  <p class="muted">进入此页后自动检查全部图片，有中文的译成俄文并填入草稿，无中文的跳过。保留原图，可单张核对修改，保存草稿后生效。</p>
  <p v-if="autoBusy" role="status">{{autoStage}}</p>
  <p v-else-if="completed||skipped||failures.length" role="status">自动处理：已翻译 {{completed}} 张，跳过 {{skipped}} 张，失败 {{failures.length}} 张。</p>
  <div class="translator-actions">
   <el-button :disabled="busy" @click="autoEnabled=!autoEnabled">{{autoEnabled?'暂停自动翻译':'继续自动翻译'}}</el-button>
   <el-button v-if="failures.length" :disabled="locked" @click="retryFailed">重试失败图片</el-button>
  </div>
  <p v-for="f in failures" :key="itemKey(f.index,f.source)" class="muted">图片 {{f.index+1}}：{{f.message}}（已保留原图）</p>
  <div class="translator-actions">
   <el-select v-model="selected" aria-label="选择待翻译图片" style="width:180px" :disabled="locked">
    <el-option v-for="(_,i) in images" :key="i" :label="i===0?'主图':`图片 ${i+1}`" :value="i" />
   </el-select>
   <el-button type="primary" :disabled="!selectedUrl||locked" :loading="busy" @click="start">查看 / 修改这张译图</el-button>
   <el-button v-if="original" :disabled="locked" @click="restore">恢复这张原图</el-button>
   <el-button v-else-if="sourceImages?.[selected]&&sourceImages[selected]!==selectedUrl" :disabled="locked" @click="restoreSource(sourceImages![selected])">使用货源原图</el-button>
  </div>
  <el-dialog v-model="opened" title="图片俄文预览" width="min(1080px, 96vw)" append-to-body :close-on-click-modal="false" :close-on-press-escape="!busy" :show-close="!busy">
   <div class="translator-body">
    <el-alert v-if="error" :title="error" type="warning" :closable="false" show-icon />
    <p v-if="busy" role="status">{{stage}}</p>
    <template v-if="result">
     <p class="muted">识别可能遗漏小字，模型也可能误译。请核对下方原文与译文；平色覆盖会改变文字周围背景，避免遮住商品。当前仅生成本地图片。</p>
     <div class="translator-previews">
      <div><b>原图 / 文字覆盖范围</b><div class="region-image"><img :src="result.originalUrl" alt="翻译前原图" /><span v-for="(r,i) in result.regions" :key="r.id" class="region-box" :style="{left:r.x/result.width*100+'%',top:r.y/result.height*100+'%',width:r.width/result.width*100+'%',height:r.height/result.height*100+'%'}">{{i+1}}</span></div></div>
      <div><b>俄文预览</b><img v-if="previewValid" :src="result.previewUrl" alt="俄文译图预览" /><p v-else class="muted">译文或位置修改后，点击“重新生成预览”。</p></div>
     </div>
     <div class="translator-actions"><el-button :disabled="busy" @click="addRegion">添加漏识别文字</el-button><el-button :loading="busy" :disabled="!result.regions.length" @click="perform(()=>translate(true))">翻译 / 重试译文</el-button><el-button :disabled="busy||!result.regions.length" @click="perform(render)">重新生成预览</el-button></div>
     <div v-for="(r,i) in result.regions" :key="r.id" class="region-editor">
      <div class="translator-actions"><b>文字 {{i+1}}</b><el-button link type="danger" :disabled="busy" @click="result.regions.splice(i,1)">保留此处原文</el-button></div>
      <div class="region-texts"><el-input v-model="r.source" :disabled="busy" type="textarea" :rows="2" :aria-label="`原文 ${i+1}`" placeholder="识别到的中文，可修改"/><el-input v-model="r.target" :disabled="busy" type="textarea" :rows="2" :aria-label="`俄文 ${i+1}`" placeholder="俄文，可修改"/></div>
      <details><summary>调整覆盖位置、尺寸和颜色</summary><div class="region-controls">
       <label v-for="(label,key) in {x:'左边距',y:'上边距',width:'宽度',height:'高度'}" :key="key">{{label}}<el-input-number v-model="r[key]" :disabled="busy" :min="key==='x'||key==='y'?0:8" :max="key==='x'||key==='width'?result.width:result.height" :precision="0" size="small" /></label>
       <label>背景色<input v-model="r.background" type="color" :disabled="busy" /></label><label>文字色<input v-model="r.color" type="color" :disabled="busy" /></label>
      </div></details>
     </div>
    </template>
   </div>
   <template #footer><el-button :disabled="busy" @click="opened=false">关闭预览</el-button><el-button type="primary" :disabled="busy||!previewValid" @click="apply">应用到当前草稿</el-button></template>
  </el-dialog>
 </section>
</template>
<style scoped>
.translator-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:12px 0}.translator-actions .el-button+.el-button{margin-left:0}.translator-body{max-height:68vh;overflow:auto}.translator-previews,.region-texts{display:grid;grid-template-columns:1fr 1fr;gap:16px}.translator-previews img{width:100%;display:block;margin-top:8px}.region-image{position:relative}.region-box{position:absolute;box-sizing:border-box;border:2px solid #e59a34;color:#fff;background:#bc650322;font:12px sans-serif;pointer-events:none}.region-editor{padding:12px 0;border-bottom:1px solid #e4e9e6}.region-controls{display:flex;flex-wrap:wrap;gap:12px;margin:10px 0}.region-controls label{display:flex;flex-direction:column;gap:4px}.region-editor summary{cursor:pointer;margin-top:10px;color:#597166}@media(max-width:600px){.translator-previews,.region-texts{grid-template-columns:1fr}.translator-previews img{max-width:400px}.translator-body{max-height:65vh}}
</style>
