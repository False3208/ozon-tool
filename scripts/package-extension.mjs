import {readdirSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {ROOT} from '../apps/server/database.mjs';
const base=path.join(ROOT,'apps/extension/.output/chrome-mv3');
const entries=[];
function visit(relative=''){for(const entry of readdirSync(path.join(base,relative),{withFileTypes:true})){const name=path.posix.join(relative,entry.name);if(entry.isDirectory())visit(name);else if(entry.isFile())entries.push([name,readFileSync(path.join(base,name))]);}}
visit();
const crc32=buffer=>{let crc=0xffffffff;for(const byte of buffer){crc^=byte;for(let n=0;n<8;n++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return(crc^0xffffffff)>>>0;};
const local=[],central=[];let offset=0;
for(const [name,body] of entries){
  const filename=Buffer.from(name),crc=crc32(body),header=Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50);header.writeUInt16LE(20,4);header.writeUInt16LE(0x800,6);header.writeUInt16LE(0x21,12);
  header.writeUInt32LE(crc,14);header.writeUInt32LE(body.length,18);header.writeUInt32LE(body.length,22);header.writeUInt16LE(filename.length,26);
  local.push(header,filename,body);
  const record=Buffer.alloc(46);record.writeUInt32LE(0x02014b50);record.writeUInt16LE(20,4);record.writeUInt16LE(20,6);record.writeUInt16LE(0x800,8);record.writeUInt16LE(0x21,14);
  record.writeUInt32LE(crc,16);record.writeUInt32LE(body.length,20);record.writeUInt32LE(body.length,24);record.writeUInt16LE(filename.length,28);record.writeUInt32LE(offset,42);
  central.push(record,filename);offset+=header.length+filename.length+body.length;
}
const directory=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);
const output=path.join(ROOT,'apps/web/public/downloads');mkdirSync(output,{recursive:true});writeFileSync(path.join(output,'shelf-extension.zip'),Buffer.concat([...local,directory,end]));
console.log(`扩展下载包已生成：${entries.length} 个文件`);
