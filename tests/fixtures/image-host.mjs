// Isolated, in-memory mock of the upload contract. Never a deployment entry point.
import http from 'node:http';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
export async function createImageHost({token,origin,maxBytes=1024**3,reserveBytes=0}) {
  const images=new Map();
  const json=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value));};
  return http.createServer(async(req,res)=>{
    const route=new URL(req.url,'http://localhost').pathname;
    if(req.method==='GET'&&images.has(route))return res.end(images.get(route));
    if(req.headers.authorization!=='Bearer '+token)return json(res,401,{error:'上传授权无效'});
    if(route==='/api/storage')return json(res,200,{usedBytes:[...images.values()].reduce((n,b)=>n+b.length,0),maxBytes,reserveBytes,freeDiskBytes:10*1024**3,remainingBytes:maxBytes,warning:false});
    if(route!=='/api/images'||req.method!=='POST')return json(res,404,{error:'接口不存在'});
    try {
      const chunks=[];for await(const chunk of req)chunks.push(chunk);
      const bytes=Buffer.concat(chunks),meta=await sharp(bytes).metadata();
      if(!['png','jpeg','webp'].includes(meta.format))throw Error('图片格式无效');
      if(bytes.length>maxBytes||reserveBytes>10*1024**3)return json(res,507,{error:'图片空间已达上限'});
      const sha256=createHash('sha256').update(bytes).digest('hex');
      const path='/published-images/'+sha256+'.'+(meta.format==='jpeg'?'jpg':meta.format);
      images.set(path,bytes);json(res,200,{url:origin+path,sha256,bytes:bytes.length});
    }catch{json(res,400,{error:'图片格式无效'});}
  });
}
