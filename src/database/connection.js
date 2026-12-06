import fs from 'node:fs';
import path from 'node:path';

let NativeDatabaseSync = null;
if (process.env.VODKA_FORCE_SQLJS !== '1') {
  try {
    ({ DatabaseSync: NativeDatabaseSync } = await import('node:sqlite'));
  } catch {
    NativeDatabaseSync = null;
  }
}

let SQL = null;
if (!NativeDatabaseSync) {
  const mod = await import('sql.js');
  const initSqlJs = mod.default ?? mod;
  SQL = await initSqlJs();
}

function normalizeSqlParams(args) {
  if (args.length === 0) return undefined;
  return args.map((v) => (v === undefined ? null : v));
}

/**
 * Wraps a sql.js Database instance with a DatabaseSync-compatible synchronous API
 * and atomic disk persistence for file-backed databases.
 */
class SqlJsAdapter {
  constructor(dbPath) {
    this.dbPath = dbPath;
    this.isMemory = dbPath === ':memory:';
    this.resolvedPath = this.isMemory ? ':memory:' : path.resolve(dbPath);
    this.txDepth = 0;
    this.closed = false;

    if (!this.isMemory && fs.existsSync(this.resolvedPath)) {
      const fileBuffer = fs.readFileSync(this.resolvedPath);
      this.raw = new SQL.Database(fileBuffer.length > 0 ? fileBuffer : undefined);
    } else {
      this.raw = new SQL.Database();
    }
  }

  flush() {
    if (this.closed || this.isMemory || this.txDepth > 0) return;
    const data = Buffer.from(this.raw.export());
    const dir = path.dirname(this.resolvedPath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${this.resolvedPath}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, this.resolvedPath);
  }

  prepare(sql) {
    const adapter = this;
    return {
      run(...args) {
        const params = normalizeSqlParams(args);
        const stmt = adapter.raw.prepare(sql);
        try {
          if (params) stmt.bind(params);
          while (stmt.step()) {
            // Drain any rows
          }
        } finally {
          stmt.free();
        }
        const changes = adapter.raw.getRowsModified();
        let lastInsertRowid = 0;
        const rowStmt = adapter.raw.prepare('SELECT last_insert_rowid() AS id');
        try {
          if (rowStmt.step()) {
            const row = rowStmt.getAsObject();
            lastInsertRowid = Number(row?.id ?? 0);
          }
        } finally {
          rowStmt.free();
        }
        adapter.flush();
        return { changes, lastInsertRowid };
      },
      get(...args) {
        const params = normalizeSqlParams(args);
        const stmt = adapter.raw.prepare(sql);
        try {
          if (params) stmt.bind(params);
          if (!stmt.step()) return undefined;
          return stmt.getAsObject();
        } finally {
          stmt.free();
        }
      },
      all(...args) {
        const params = normalizeSqlParams(args);
        const stmt = adapter.raw.prepare(sql);
        const rows = [];
        try {
          if (params) stmt.bind(params);
          while (stmt.step()) {
            rows.push(stmt.getAsObject());
          }
          return rows;
        } finally {
          stmt.free();
        }
      },
    };
  }

  exec(sql) {
    this.raw.exec(sql);
    const trimmed = sql.trim().toUpperCase();
    if (trimmed === 'COMMIT') {
      this.txDepth = Math.max(0, this.txDepth - 1);
      this.flush();
    } else if (trimmed === 'ROLLBACK') {
      this.txDepth = Math.max(0, this.txDepth - 1);
    } else if (trimmed.startsWith('BEGIN')) {
      this.txDepth += 1;
    } else if (!trimmed.startsWith('PRAGMA') && !trimmed.startsWith('SELECT')) {
      this.flush();
    }
  }

  close() {
    if (this.closed) return;
    this.flush();
    this.closed = true;
    this.raw.close();
  }
}

/**
 * Opens a local SQLite connection using built-in node:sqlite (Node 22+)
 * or pure-WASM sql.js fallback (Node 20+).
 */
export class SqliteConnection {
  /**
   * @param {string} dbPath
   */
  constructor(dbPath = './data/vodka-music.sqlite') {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    }

    if (NativeDatabaseSync) {
      this.driver = 'node:sqlite';
      this.db = new NativeDatabaseSync(dbPath);
      this.db.exec(`
        PRAGMA foreign_keys = ON;
        PRAGMA journal_mode = WAL;
        PRAGMA busy_timeout = 5000;
      `);
    } else {
      this.driver = 'sql.js';
      this.db = new SqlJsAdapter(dbPath);
      this.db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  /**
   * Executes a synchronous callback inside an atomic SQLite transaction.
   * @template T
   * @param {() => T} fn
   * @returns {T}
   */
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback errors if connection already closed
      }
      throw error;
    }
  }

  prepare(sql) {
    return this.db.prepare(sql);
  }

  exec(sql) {
    return this.db.exec(sql);
  }

  close() {
    this.db.close();
  }
}
