import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { SqliteConnection } from '../src/database/connection.js';
import { runMigrations } from '../src/database/migrate.js';
import { DEFAULTS } from '../config/defaults.js';

dotenv.config({ quiet: true });

export function restoreDatabase(backupPath, targetDbPath) {
  const src = path.resolve(backupPath);
  const dest = path.resolve(targetDbPath);

  if (!fs.existsSync(src)) {
    throw new Error(`Backup file not found: ${src}`);
  }

  // Validate backup is a readable SQLite file before overwriting target
  const probe = new SqliteConnection(src);
  try {
    probe.exec('PRAGMA quick_check');
  } finally {
    probe.close();
  }

  fs.mkdirSync(path.dirname(dest), { recursive: true });

  let safetyBackup = null;
  if (fs.existsSync(dest)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    safetyBackup = `${dest}.pre-restore-${stamp}.bak`;
    fs.copyFileSync(dest, safetyBackup);
  }

  for (const suffix of ['', '-wal', '-shm']) {
    if (suffix && fs.existsSync(`${dest}${suffix}`)) {
      fs.unlinkSync(`${dest}${suffix}`);
    }
  }

  fs.copyFileSync(src, dest);

  const restoredConn = new SqliteConnection(dest);
  try {
    const migrationResult = runMigrations(restoredConn);
    return { restoredTo: dest, safetyBackup, appliedMigrations: migrationResult.applied };
  } finally {
    restoredConn.close();
  }
}

if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('restore-db.js')) {
  const backupFile = process.argv[2];
  const forceFlag = process.argv.includes('--force');

  if (!backupFile || !forceFlag) {
    console.error('Usage: node scripts/restore-db.js <backup-file-path> --force');
    console.error('Stop the running bot before restoring the SQLite database.');
    process.exit(1);
  }

  const dbPath = process.env.DATABASE_PATH || DEFAULTS.DATABASE_PATH;
  try {
    const result = restoreDatabase(backupFile, dbPath);
    console.log('Database restored cleanly:', result);
  } catch (error) {
    console.error('Database restore failed:', error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
