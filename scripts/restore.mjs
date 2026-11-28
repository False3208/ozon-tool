import { existsSync, readFileSync, mkdirSync, cpSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync, backup } from 'node:sqlite';
import { ROOT, migrations, openDatabase, createBackup } from '../apps/server/database.mjs';
import { acquireLock } from '../apps/server/lock.mjs';

export async function restoreBackup(directory, root = ROOT) {
  const folder = path.resolve(directory);
  const sourceFile = path.join(folder, 'workspace.sqlite');
  const manifest = JSON.parse(readFileSync(path.join(folder, 'manifest.json'), 'utf8'));
  if (!Number.isInteger(manifest.schema) || manifest.schema > migrations.at(-1).version)
    throw new Error('备份来自更高版本，请先安装对应程序。');
  const source = new DatabaseSync(sourceFile, { readOnly: true });
  let release;
  let sourceClosed = false;
  const staging = path.join(root, 'tmp', `restore-${Date.now()}.sqlite`);
  try {
    if (source.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok')
      throw new Error('备份数据库完整性检查失败');
    if (source.prepare('PRAGMA user_version').get().user_version !== manifest.schema)
      throw new Error('备份清单与数据库版本不匹配');
    release = acquireLock(root);
    mkdirSync(path.join(root, 'tmp'), { recursive: true });
    let safetyBackup = null;
    if (existsSync(path.join(root, 'data', 'workspace.sqlite'))) {
      const current = await openDatabase(root);
      try {
        safetyBackup = await createBackup(current, root);
        current.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      } finally {
        current.close();
      }
    }
    await backup(source, staging);
    source.close();
    sourceClosed = true;
    // Media copy happens before DB replacement. If copying fails the old DB remains usable.
    if (existsSync(path.join(folder, 'media')))
      cpSync(path.join(folder, 'media'), path.join(root, 'media'), { recursive: true });
    const target = path.join(root, 'data', 'workspace.sqlite');
    renameSync(staging, target);
    for (const suffix of ['-wal', '-shm']) rmSync(target + suffix, { force: true });
    return { restoredFrom: folder, safetyBackup: safetyBackup?.path || null };
  } finally {
    if (!sourceClosed) source.close();
    release?.();
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2])
    throw new Error('用法：node scripts/restore.mjs "备份目录"。请先关闭工作台。');
  console.log(await restoreBackup(process.argv[2]));
}
