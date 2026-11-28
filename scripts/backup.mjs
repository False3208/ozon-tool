import { openDatabase, createBackup } from '../apps/server/database.mjs';
const db = await openDatabase();
try {
  console.log((await createBackup(db)).path);
} finally {
  db.close();
}
