import fs from 'node:fs';
import path from 'node:path';
import { migration001Initial } from './migrations/001_initial.js';
import { migration002NoPrefix } from './migrations/002_no_prefix.js';

export const MIGRATIONS = [migration001Initial, migration002NoPrefix];

/**
 * Creates a timestamped backup copy of a file-backed SQLite DB before pending migrations run.
 * @param {import('./connection.js').SqliteConnection} conn
 */
export function backupBeforeMigration(conn) {
  if (!conn.dbPath || conn.dbPath === ':memory:') return null;
  const resolved = path.resolve(conn.dbPath);
  if (!fs.existsSync(resolved)) return null;

  const stats = fs.statSync(resolved);
  if (stats.size === 0) return null;

  try {
    conn.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } catch {
    // Proceed with direct file copy if checkpoint fails
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = `${resolved}.pre-migrate-${stamp}.bak`;
  fs.copyFileSync(resolved, backupPath);
  return backupPath;
}

/**
 * Applies pending versioned SQLite migrations inside atomic transactions.
 * @param {import('./connection.js').SqliteConnection} conn
 * @param {{ logger?: import('pino').Logger, migrations?: typeof MIGRATIONS }} [options]
 * @returns {{ applied: string[], backupPath: string | null }}
 */
export function runMigrations(conn, options = {}) {
  const migrations = options.migrations ?? MIGRATIONS;

  conn.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = conn.prepare('SELECT id FROM schema_migrations').all();
  const appliedSet = new Set(appliedRows.map((row) => row.id));
  const pending = migrations.filter((m) => !appliedSet.has(m.id));

  if (pending.length === 0) {
    return { applied: [], backupPath: null };
  }

  const backupPath = backupBeforeMigration(conn);
  if (backupPath) {
    options.logger?.info({ backupPath }, 'Created pre-migration SQLite backup');
  }

  const applied = [];
  const insertMigration = conn.prepare(
    'INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)',
  );

  for (const migration of pending) {
    conn.transaction(() => {
      migration.up(conn);
      insertMigration.run(migration.id, new Date().toISOString());
    });
    applied.push(migration.id);
    options.logger?.info({ migrationId: migration.id }, 'Applied SQLite migration');
  }

  return { applied, backupPath };
}
