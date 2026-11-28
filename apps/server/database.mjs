import { DatabaseSync, backup } from 'node:sqlite';
import { mkdirSync, existsSync, cpSync, writeFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
export const migrations = [
  {
    version: 1,
    sql: `
  CREATE TABLE products (id TEXT PRIMARY KEY, source TEXT NOT NULL, source_key TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(source,source_key));
  CREATE TABLE stores (id TEXT PRIMARY KEY, body TEXT NOT NULL, secret TEXT, created_at TEXT NOT NULL);
  CREATE TABLE drafts (id TEXT PRIMARY KEY, product_id TEXT, revision INTEGER NOT NULL DEFAULT 1, body TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE jobs (id TEXT PRIMARY KEY, draft_id TEXT NOT NULL, revision INTEGER NOT NULL, store_id TEXT NOT NULL, mode TEXT NOT NULL, status TEXT NOT NULL, snapshot TEXT NOT NULL, remote_id TEXT, result TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(draft_id,revision));
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE INDEX jobs_status ON jobs(status);
`,
  },
  {
    version: 2,
    sql: `
  CREATE TABLE workflows (id TEXT PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE workflow_browser_commands (id TEXT PRIMARY KEY, workflow_id TEXT NOT NULL REFERENCES workflows(id), input_revision INTEGER NOT NULL, input_epoch INTEGER NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL, payload TEXT NOT NULL, lease_token TEXT, lease_until TEXT, result TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE INDEX workflow_commands_pending ON workflow_browser_commands(status,created_at);
  CREATE INDEX workflow_commands_workflow ON workflow_browser_commands(workflow_id);
  CREATE TABLE workflow_approvals (id TEXT PRIMARY KEY, workflow_id TEXT NOT NULL REFERENCES workflows(id), kind TEXT NOT NULL, workflow_revision INTEGER NOT NULL, snapshot TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE INDEX workflow_approvals_workflow ON workflow_approvals(workflow_id,created_at);
`,
  },
];

migrations.push({
  version: 3,
  // Pinned copy of the original ledger schema; future vendor updates cannot alter it.
  sql: readFileSync(new URL('./migrations/003-pricing-ledger.sql', import.meta.url), 'utf8'),
});

export async function openDatabase(dataRoot = ROOT) {
  for (const dir of ['data', 'media', 'backups', 'logs', 'tmp'])
    mkdirSync(path.join(dataRoot, dir), { recursive: true });
  const filename = path.join(dataRoot, 'data', 'workspace.sqlite');
  const existed = existsSync(filename);
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version > migrations.at(-1).version) {
    db.close();
    throw new Error('数据库版本高于程序，请使用对应的新版本，不可直接降级。');
  }
  if (existed && version < migrations.at(-1).version)
    await backup(db, path.join(dataRoot, 'backups', `before-migration-${Date.now()}.sqlite`));
  for (const migration of migrations.filter((x) => x.version > version)) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(migration.sql);
      db.exec(`PRAGMA user_version=${migration.version}; COMMIT;`);
    } catch (e) {
      db.exec('ROLLBACK');
      db.close();
      throw e;
    }
  }
  return db;
}

export async function createBackup(db, root = ROOT) {
  const name = `backup-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  const dir = path.join(root, 'backups', name);
  mkdirSync(dir, { recursive: true });
  await backup(db, path.join(dir, 'workspace.sqlite'));
  cpSync(path.join(root, 'media'), path.join(dir, 'media'), { recursive: true });
  writeFileSync(
    path.join(dir, 'manifest.json'),
    JSON.stringify(
      {
        version: '0.1.0',
        schema: db.prepare('PRAGMA user_version').get().user_version,
        createdAt: new Date().toISOString(),
        credentials: 'Windows DPAPI: restore on the same Windows account and machine',
      },
      null,
      2,
    ),
  );
  return { name, path: dir };
}
