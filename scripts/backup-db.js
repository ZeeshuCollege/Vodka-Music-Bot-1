import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { SqliteConnection } from '../src/database/connection.js';
import { DEFAULTS } from '../config/defaults.js';

dotenv.config({ quiet: true });

export function backupDatabase(dbPath, outputPath) {
  const sourcePath = path.resolve(dbPath);
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`Database file not found at ${sourcePath}`);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const destination = outputPath
    ? path.resolve(outputPath)
    : `${sourcePath}.${stamp}.bak`;

  fs.mkdirSync(path.dirname(destination), { recursive: true });

  const conn = new SqliteConnection(sourcePath);
  try {
    try {
      conn.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch {
      // Ignored on drivers without WAL mode
    }
  } finally {
    conn.close();
  }

  fs.copyFileSync(sourcePath, destination);
  return destination;
}

if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('backup-db.js')) {
  const dbPath = process.env.DATABASE_PATH || DEFAULTS.DATABASE_PATH;
  const outArg = process.argv[2];
  try {
    const dest = backupDatabase(dbPath, outArg);
    console.log(`Database backed up cleanly to: ${dest}`);
  } catch (error) {
    console.error('Database backup failed:', error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
