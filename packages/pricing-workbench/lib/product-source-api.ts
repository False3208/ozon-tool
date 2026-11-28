import {readPublicSource,SourceError,shareTitle} from './source-reader.ts';
import {parseProductPage} from './product-source.ts';
export async function productSourceResponse(request:Request,fetcher:typeof fetch=fetch){
 const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
 try{
  if(request.headers.get('origin')!==new URL(request.url).origin||request.headers.get('sec-fetch-site')==='cross-site')return Response.json({ok:false,code:'origin',message:'请从定价工具页面提交链接。'},{status:403,headers});
  if(!request.headers.get('content-type')?.startsWith('application/json'))return Response.json({ok:false,code:'format',message:'请求格式不正确。'},{status:415,headers});
  if(Number(request.headers.get('content-length')||0)>10000)throw new SourceError('invalid_url','请求内容过长。');
  const reader=request.body?.getReader();if(!reader)throw new SourceError('invalid_url','请求内容为空。');
  let size=0;const chunks:Uint8Array[]=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>10000){await reader.cancel();throw new SourceError('invalid_url','请求内容过长。')}chunks.push(value)}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}const body=new TextDecoder().decode(bytes);
  const input=JSON.parse(body);if(typeof input.url!=='string')throw new SourceError('invalid_url','请填写商品链接。');
  const page=await readPublicSource(input.url,fetcher),product=parseProductPage(page.body,page.url);
  if(!product.title&&shareTitle(input.url)){product.title=shareTitle(input.url);product.warnings.push('商品名称来自分享文案，尚未与页面标题核对。');}
  return Response.json({ok:true,product},{headers});
 }catch(e){
  const code=e instanceof SourceError?e.code:(e as Error).name==='TimeoutError'?'timeout':'unavailable';
  const message=e instanceof SourceError?e.message:code==='timeout'?'来源读取超时，没有取得新价格。可打开原页后导入商品资料。':'未取得可解析的商品资料；没有修改采购价或利润。';
  return Response.json({ok:false,code,message,resolvedUrl:e instanceof SourceError?e.resolvedUrl:undefined,fetchedAt:new Date().toISOString()},{status:422,headers});
 }
}
