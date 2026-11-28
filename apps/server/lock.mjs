import { mkdirSync, writeFileSync, readFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
function processIdentity(pid){
  if(process.platform!=='linux')return null;
  try{
    const stat=readFileSync(`/proc/${pid}/stat`,'utf8');
    const started=stat.slice(stat.lastIndexOf(')')+2).split(' ')[19];
    return readFileSync('/proc/sys/kernel/random/boot_id','utf8').trim()+':'+started;
  }catch{return null;}
}

// Keep a single task worker per data directory, even when two ports are used.
export function acquireLock(root) {
  mkdirSync(path.join(root, 'data'), { recursive: true });
  const filename = path.join(root, 'data', 'server.lock');
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      writeFileSync(
        filename,
        JSON.stringify({ pid: process.pid, identity:processIdentity(process.pid), startedAt: new Date().toISOString() }),
        { flag: 'wx' },
      );
      return () => {
        try {
          const lock = JSON.parse(readFileSync(filename, 'utf8'));
          if (lock.pid === process.pid) unlinkSync(filename);
        } catch {}
      };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let lock;
      try {
        lock = JSON.parse(readFileSync(filename, 'utf8'));
      } catch {
        throw new Error('服务锁文件无法读取，请检查 data/server.lock');
      }
      let alive = true;
      try {
        process.kill(lock.pid, 0);
      } catch (e) {
        if (e.code === 'ESRCH') alive = false;
      }
      // Container restarts can reuse the same PID; verify its kernel start time.
      const identity=processIdentity(lock.pid);
      if(alive&&lock.identity&&identity&&lock.identity!==identity)alive=false;
      if (alive)
        throw new Error(
          '这个数据目录已有工作台运行。请先关闭旧进程，不能同时启动两个发布任务处理器。',
        );
      unlinkSync(filename);
    }
  }
  throw new Error('无法取得工作台运行锁');
}
