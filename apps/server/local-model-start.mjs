import {execFile} from 'node:child_process';
import {existsSync} from 'node:fs';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
const execute=promisify(execFile);
const script=process.env.WORKSPACE_MODEL_START_SCRIPT || fileURLToPath(new URL('../../local-model/Start-LocalLLM.ps1',import.meta.url));
// Only the installed local runtime can be launched. URLs/settings never become shell commands.
export function createLocalModelStarter({setting,platform=process.platform,exists=existsSync,
  now=Date.now,log=console.warn,
  health=async()=>{
    try {const r=await fetch('http://127.0.0.1:18080/health',{signal:AbortSignal.timeout(1500),redirect:'error'});
      return r.ok&&(await r.json()).status==='ok';}catch{return false;}
  },
  launch=()=>execute('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,'-NoBrowser'],
    {windowsHide:true,timeout:150000,maxBuffer:128*1024}),
}={}) {
  let pending=null,lastAttempt=-Infinity;
  return function ensureLocalModel() {
    if(platform!=='win32')return Promise.resolve('skipped');
    const configs=[setting('aiConfig'),setting(`translationProvider:${setting('translationActive')}`)];
    if(!configs.some(c=>c?.model==='gemma-local'&&/^http:\/\/(?:127\.0\.0\.1|localhost):18080\/v1\/?$/.test(c.baseUrl)))
      return Promise.resolve('skipped');
    if(pending)return pending;
    if(now()-lastAttempt<30000)return Promise.resolve('cooldown');
    lastAttempt=now();
    pending=(async()=>{
      if(await health())return 'ready';
      if(!exists(script))throw Error('本地模型启动脚本不存在');
      await launch();
      return 'started';
    })().catch(()=>{log('本地模型自动启动失败，请检查配置的本地启动脚本；工作台仍可使用。');return 'failed';})
      .finally(()=>{pending=null;});
    return pending;
  };
}
