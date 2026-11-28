import {readFile} from 'node:fs/promises';
import {unlinkSync} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {requireValue} from '../../packages/core/errors.mjs';
const local=/^\/media\/[a-z0-9-]+\.(jpg|png|webp)$/;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export class ImagePublisher{
 constructor({root,workspace,fetchImpl=fetch}){this.root=root;this.w=workspace;this.fetchImpl=fetchImpl;this.busy=new Set();}
 status(){const c=this.w.setting('imagePublishing')||{};return {origin:c.origin||'',hasToken:!!c.secret,cleanup:c.cleanup!==false};}
 async configure(input){
  let u;try{u=new URL(input.origin);}catch{throw Error('请填写图片服务 HTTPS 地址');}
  requireValue(u.protocol==='https:'&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash,'图片服务必须为 HTTPS 域名，不含路径和凭据');
  const old=this.w.setting('imagePublishing')||{};
  requireValue(!input.token||/^[a-f0-9]{64}$/.test(input.token),'上传令牌格式不正确');
  const secret=input.token?await this.w.vault('protect',input.token):old.origin===u.origin?old.secret:null;
  requireValue(secret,'请填写该图片服务的上传令牌');this.w.setSetting('imagePublishing',{origin:u.origin,secret,cleanup:input.cleanup!==false});return this.status();
 }
 redirect(url){return this.w.setting('publishedMedia:'+url)?.url||null;}
 async storage(){const c=this.w.setting('imagePublishing');requireValue(c?.secret,'请先配置图片自动上传');const token=await this.w.vault('unprotect',c.secret);
  const r=await this.fetchImpl(c.origin+'/api/storage',{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(15000)});requireValue(r.ok,'无法连接图片存储，请检查网址和上传令牌');return r.json();}
 async verify(url,digest){const r=await this.fetchImpl(url,{redirect:'error',signal:AbortSignal.timeout(30000)});
  requireValue(r.ok,'公网图片校验失败，本地图片保留');let size=0;const chunks=[];for await(const chunk of r.body){size+=chunk.length;requireValue(size<=8*1024*1024,'公网图片校验失败：文件过大');chunks.push(chunk);}
  requireValue(hash(Buffer.concat(chunks))===digest,'公网图片校验失败：内容不一致，本地图片保留');}
 async publish(id,input){
  requireValue(!this.busy.has(id),'图片正在上传，请稍候',409);this.busy.add(id);
  try{
   const draft=this.w.draft(id);requireValue(draft.revision===input.revision,'草稿已更新，请重新保存',409);
   const urls=[...new Set([...draft.images,...draft.variants.map(v=>v.image).filter(Boolean)].filter(u=>u.startsWith('/media/')))];
   if(!urls.length)return {draft,uploaded:0,cleaned:0};
   const c=this.w.setting('imagePublishing');requireValue(c?.secret,'请在设置与维护配置图片自动上传服务；本地图片尚未上传');
   const token=await this.w.vault('unprotect',c.secret),mapping=new Map();
   for(const url of urls){
    requireValue(local.test(url),'本地图片路径无效');const cached=this.w.setting('publishedMedia:'+url);
    let bytes;try{bytes=await readFile(path.join(this.root,url));}catch(e){if(e.code!=='ENOENT'||!cached)throw e;}
    const digest=bytes?hash(bytes):cached.sha256;
    let record=cached?.sha256===digest?cached:null;
    if(!record){
     requireValue(bytes?.length>0&&bytes.length<=8*1024*1024,'图片大小无效');
     const response=await this.fetchImpl(c.origin+'/api/images',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/octet-stream'},body:bytes,redirect:'error',signal:AbortSignal.timeout(60000)});
     let result;try{result=await response.json();}catch{throw Error('图片上传服务返回异常，本地图片保留');}
     requireValue(response.ok,result.error||'图片上传失败，本地图片保留');
     requireValue(result.sha256===digest&&result.bytes===bytes.length&&new RegExp('^'+c.origin.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'/published-images/'+digest+'\\.(jpg|png|webp)$').test(result.url),'上传结果校验失败，本地图片保留');
     record={url:result.url,sha256:digest,bytes:bytes.length};
    }
    await this.verify(record.url,digest);mapping.set(url,record);this.w.setSetting('publishedMedia:'+url,record);
   }
   requireValue(this.w.draft(id).revision===input.revision,'上传期间草稿已更新，本地图片保留，请重新保存',409);
   const saved=this.w.saveDraft(id,{...draft,images:draft.images.map(u=>mapping.get(u)?.url||u),variants:draft.variants.map(v=>({...v,...(v.image?{image:mapping.get(v.image)?.url||v.image}:{})}))});
   // Translate-history previews follow the public copy; original OCR assets are preserved.
   const key='imageTranslation:'+id,history=this.w.setting(key);
   if(Array.isArray(history))this.w.setSetting(key,history.map(h=>({...h,...(mapping.has(h.previewUrl)?{previewUrl:mapping.get(h.previewUrl).url}:{})})));
   let cleaned=0;
   if(c.cleanup!==false)for(const url of urls){
    const quoted=JSON.stringify(url);let referenced=false;
    for(const [table,column] of [['products','body'],['drafts','body'],['jobs','snapshot'],['workflows','body'],['workflow_approvals','snapshot'],['workflow_browser_commands','payload'],['workflow_browser_commands','result']])
     if(this.w.db.prepare(`SELECT 1 FROM ${table} WHERE instr(${column},?)>0 LIMIT 1`).get(quoted)){referenced=true;break;}
    if(!referenced)for(const row of this.w.db.prepare("SELECT value FROM settings").all())
     if(String(row.value).includes(quoted)){referenced=true;break;}
    // No await between checking references and unlinking: another request must not
    // add a saved reference in the middle of this single-workspace operation.
    if(!referenced){try{unlinkSync(path.join(this.root,url));cleaned++;}catch(e){if(e.code!=='ENOENT')this.w.event('image-cleanup','图片已上传，暂未能清理本地文件');}}
   }
   return {draft:saved,uploaded:urls.length,cleaned};
  }finally{this.busy.delete(id);}
 }
}
