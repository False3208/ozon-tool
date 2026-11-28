export const SOURCE_DOMAINS=['global-help.ozon.com','docs.ozon.ru','seller.ozon.ru','ozon.ru','ozon.com','eec.eaeunion.org','customs.gov.ru','cbr.ru','market.yandex.ru','dns-shop.ru','regard.ru','technopark.ru','1688.com','jd.com','tmall.com','taobao.com','suning.com','vip.com','incott.net','mojhon.cn','doiokb.com','smallrig.com','ugreen.com','baseus.com','sandisk.com','kingston.com'];
export class SourceError extends Error{code:string;resolvedUrl?:string;constructor(code:string,message:string,resolvedUrl?:string){super(message);this.code=code;this.resolvedUrl=resolvedUrl}}
export function sourceUrl(input:string):URL{
 if(typeof input!=='string'||input.length>6000)throw new SourceError('invalid_url','链接过长或格式不正确。');
 const raw=input.trim().replaceAll('&amp;','&');
 const found=raw.match(/https?:\/\/[^\s<>"“”]+/g);
 if(!found||found.length!==1)throw new SourceError('invalid_url','请粘贴一个完整商品链接；分享文案中也只能包含一个链接。');
 let u:URL;try{u=new URL(found[0].replace(/[，。；、）》」】]+$/g,''))}catch{throw new SourceError('invalid_url','无法识别商品链接。')}
 if(u.username||u.password||u.port||!SOURCE_DOMAINS.some(d=>u.hostname===d||u.hostname.endsWith('.'+d)))throw new SourceError('unsupported_domain','暂不支持该网址。可使用1688、京东、淘宝、天猫、苏宁、唯品会及页面列出的品牌官网完整链接。');
 if(u.protocol==='http:')u.protocol='https:';
 if(u.protocol!=='https:')throw new SourceError('invalid_url','商品链接必须使用 https。');
 u.hash='';return u;
}
export function sourceBlocked(body:string,url:string){
 if(/(?:login|passport|signin)\./i.test(new URL(url).hostname)||/_____tmd_____|x5secdata|captcha-container|challenge-platform|nc-container|baxia-dialog/.test(body)||/<title[^>]*>[^<]*(?:captcha|access denied|just a moment|robot|доступ ограничен|验证|验证码|安全检查|请登录|用户登录|登录页面)/i.test(body))return true;
 return false;
}
export function decodeHtml(s:string){return s.replace(/&(?:nbsp|amp|quot|apos|#39|lt|gt);/g,m=>({'&nbsp;':' ','&amp;':'&','&quot;':'"','&apos;':"'",'&#39;':"'",'&lt;':'<','&gt;':'>'}[m]||m)).replace(/&#(x[0-9a-f]+|\d+);/gi,(_,n)=>{const v=n[0].toLowerCase()==='x'?parseInt(n.slice(1),16):Number(n);return v<=0x10ffff?String.fromCodePoint(v):'�'});}
export const cleanText=(s:string)=>decodeHtml(s.replace(/<script\b[\s\S]*?<\/script>/gi,' ').replace(/<style\b[\s\S]*?<\/style>/gi,' ').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ')).trim();
export function shareTitle(raw:string){return cleanText(raw.match(/^[\s]*【([^【】]{4,500})】/)?.[1]||'');}
// 1688 QR links may return a plain-text app URI with HTTP 200, rather than an
// HTTP redirect. Extract only its public web target; never execute the URI.
export function sharedWebTarget(body:string,current:URL):URL|null{
 if(current.hostname!=='qr.1688.com'||!/^\/s\//.test(current.pathname))return null;
 const raw=decodeHtml(body.trim());let target:string;
 if(raw.startsWith('wireless1688://')){
  let deep:URL;try{deep=new URL(raw)}catch{throw new SourceError('share_link','分享链接返回了无法识别的手机阿里地址。');}
  if(deep.hostname!=='ma.m.1688.com'||deep.pathname!=='/plugin'||deep.username||deep.password||deep.port)throw new SourceError('share_link','未识别该分享地址，请复制商品详情页链接。');
  target=deep.searchParams.get('url')||'';
 }else if(/^https?:\/\/[^\s<>]+$/.test(raw))target=raw;
 else throw new SourceError('share_link','已访问分享短链，但未找到可验证的网页商品地址。请在手机阿里打开商品后复制详情页链接。');
 const next=sourceUrl(target);
 if(!['m.1688.com','detail.1688.com'].includes(next.hostname)||!/^\/offer\/\d+\.html$/.test(next.pathname))throw new SourceError('share_link','分享链接没有指向1688商品详情，未继续请求。');
 return next;
}
export async function readPublicSource(raw:string,fetcher:typeof fetch=fetch){
 let url=sourceUrl(raw);const requestedUrl=url.href,signal=AbortSignal.timeout(20000);let res:Response|undefined;
 for(let n=0;n<4;n++){
  if(/(?:login|passport|signin)\./i.test(url.hostname))throw new SourceError('auth_required','来源跳转到登录页。请在原平台登录查看，或使用有权限的商品数据接口。');
  res=await fetcher(url,{redirect:'manual',signal,headers:{Accept:'text/html,application/xml,application/xhtml+xml,application/json','User-Agent':'PricingWorkbench/2.0 (public product metadata reader)'}});
  if([301,302,303,307,308].includes(res.status)){const location=res.headers.get('location');await res.body?.cancel();if(!location)throw new SourceError('redirect','来源没有提供跳转地址。');url=sourceUrl(new URL(location,url).href);if(n===3)throw new SourceError('redirect','来源跳转过多，未读取商品。');continue;}
 if(!res?.ok)throw new SourceError('unavailable',`来源未允许公开读取（HTTP ${res?.status??'未知'}）。未取得商品价格。`);
 if(!/text|xml|html|json/i.test(res.headers.get('content-type')||''))throw new SourceError('file','该链接是下载文件，请在原网页下载后导入。');
 const reader=res.body?.getReader();if(!reader)throw new SourceError('empty','来源未返回正文。');const chunks:Uint8Array[]=[];let size=0;
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2500000){await reader.cancel();throw new SourceError('too_large','页面超过2.5 MB读取上限，请导入商品数据或粘贴关键资料。');}chunks.push(value)}
 const all=new Uint8Array(size);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.byteLength}
 const charset=/charset\s*=\s*["']?([\w-]+)/i.exec(res.headers.get('content-type')||'')?.[1]||'utf-8';
 let body:string;try{body=new TextDecoder(charset).decode(all)}catch{body=new TextDecoder().decode(all)}
 if(sourceBlocked(body,url.href))throw new SourceError('auth_required','来源返回了风控、验证码或登录页，没有返回商品详情。请打开商品页核对，或导入已取得的商品资料。',url.origin+url.pathname);
 const next=sharedWebTarget(body,url);if(next){url=next;if(n===3)throw new SourceError('redirect','来源跳转过多，未读取商品。');continue;}
 return {body,url:url.href,requestedUrl,contentType:res.headers.get('content-type')||''};
 }
 throw new SourceError('redirect','来源跳转过多，未读取商品。');
}
