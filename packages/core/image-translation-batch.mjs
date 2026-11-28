// Serial processing keeps the single-slot local model within its memory budget.
/** @param {{images:string[],history?:any[],request:Function,isCurrent:Function,onResult:Function,onProgress?:Function,shouldSkip?:Function}} options */
export async function translateImageBatch({images,history=[],request,isCurrent,onResult,onProgress=()=>{},shouldSkip=()=>false}) {
 const cache=new Map(history.filter(h=>h.sourceUrl).map(h=>[h.sourceUrl,h]));
 for(const [index,source] of images.entries()) {
  if(!isCurrent(index,source))return;
  if(shouldSkip(index,source))continue;
  onProgress(index,images.length);
  try {
   if(history.some(h=>h.previewUrl===source)) {await onResult({index,source,status:'skipped'});continue;}
   let data=cache.get(source);
   if(!data)data=await request('analyze',{url:source});
   if(!isCurrent(index,source))return;
   if(!data.regions.length) {cache.set(source,data);await onResult({index,source,status:'skipped'});continue;}
   if(!data.previewUrl) {
    data=await request('translate',{id:data.id,regions:data.regions});
    if(!isCurrent(index,source))return;
    data=await request('render',{id:data.id,regions:data.regions});
   }
   if(!isCurrent(index,source))return;
   cache.set(source,data);
   await onResult({index,source,status:'translated',url:data.previewUrl});
  }catch(error){
   if(!isCurrent(index,source))return;
   await onResult({index,source,status:'failed',message:error.message||'图片翻译失败'});
  }
 }
}
