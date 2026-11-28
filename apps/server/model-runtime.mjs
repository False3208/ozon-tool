export async function modelRuntime(workspace,{platform=process.platform,fetchImpl=fetch}={}){
 const c=workspace.setting('translationProvider:custom')||workspace.setting('aiConfig');
 if(!c?.model||!c?.baseUrl)return {ready:false,state:'unconfigured',message:'尚未配置本机译图模型'};
 let url;try{url=new URL(c.baseUrl);}catch{return {ready:false,state:'unconfigured',message:'模型地址格式不正确'};}
 if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname))return {ready:false,state:'unsupported',message:'图片翻译目前使用本机模型，请配置本机模型地址'};
 if(platform!=='win32')return {ready:false,state:'unsupported',message:'图片文字识别需要 Windows OCR，请在 Windows 上运行工作台。'};
 try{
  const headers={};if(c.secret)headers.Authorization='Bearer '+await workspace.vault('unprotect',c.secret);
  const r=await fetchImpl(c.baseUrl.replace(/\/$/,'')+'/models',{headers,redirect:'error',signal:AbortSignal.timeout(2500)});
  if(!r.ok)throw Error();const body=await r.json();if(!body.data?.some(m=>m.id===c.model))throw Error();
  return {ready:true,state:'ready',message:'本机模型在线；图片识别仍需 Windows OCR 语言包'};
 }catch{return {ready:false,state:'offline',message:'本机模型离线或尚在启动，请稍后重新检查；图片会保留。'};}
}
