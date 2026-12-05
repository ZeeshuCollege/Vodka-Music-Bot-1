import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadEnv } from '../src/config/env.js';
import { SqliteConnection } from '../src/database/connection.js';

/**
 * Checks whether the current Node.js runtime meets minimum semver requirements.
 * @param {string} [versionStr]
 * @param {[number, number, number]} [minimum]
 */
export function checkNodeVersion(versionStr = process.versions.node, minimum = [22, 22, 2]) {
  const parts = String(versionStr)
    .split('.')
    .slice(0, 3)
    .map((n) => Number.parseInt(n, 10) || 0);
  const [maj = 0, min = 0, patch = 0] = parts;
  const [reqMaj, reqMin, reqPatch] = minimum;

  const ok =
    maj > reqMaj ||
    (maj === reqMaj && min > reqMin) ||
    (maj === reqMaj && min === reqMin && patch >= reqPatch);

  return {
    ok,
    current: versionStr,
    required: minimum.join('.'),
  };
}

/**
 * Verifies SQLite connectivity and reports applied migrations without mutating schema.
 * @param {string} dbPath
 */
export function checkSqliteDatabase(dbPath) {
  const isMemory = dbPath === ':memory:';
  const resolved = isMemory ? ':memory:' : path.resolve(dbPath);
  const existed = isMemory || fs.existsSync(resolved);

  const conn = new SqliteConnection(resolved);
  try {
    const tableExists = Boolean(
      conn
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'")
        .get(),
    );

    if (!tableExists) {
      return {
        ok: true,
        existed,
        migrated: false,
        appliedMigrations: 0,
      };
    }

    const row = conn.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get();
    return {
      ok: true,
      existed,
      migrated: true,
      appliedMigrations: Number(row?.count ?? 0),
    };
  } finally {
    conn.close();
  }
}

/**
 * Probes NodeLink HTTP REST endpoint without exposing authorization credentials.
 * @param {{
 *   host: string,
 *   port: number,
 *   password: string,
 *   secure?: boolean,
 *   timeoutMs?: number,
 *   fetchImpl?: typeof fetch
 * }} params
 */
export async function probeNodeLink({
  host,
  port,
  password,
  secure = false,
  timeoutMs = 4000,
  fetchImpl = fetch,
}) {
  const protocol = secure ? 'https' : 'http';
  const baseUrl = `${protocol}://${host}:${port}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (typeof timer.unref === 'function') timer.unref();

  try {
    const response = await fetchImpl(`${baseUrl}/v4/info`, {
      method: 'GET',
      headers: {
        Authorization: password,
      },
      signal: controller.signal,
    });

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        reachable: true,
        authenticated: false,
        status: response.status,
        error: 'NodeLink rejected NODELINK_PASSWORD (HTTP authentication failure).',
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        reachable: true,
        authenticated: false,
        status: response.status,
        error: `NodeLink returned HTTP ${response.status}.`,
      };
    }

    const info = await response.json().catch(() => null);
    return {
      ok: true,
      reachable: true,
      authenticated: true,
      status: response.status,
      version: info?.version?.semver ?? info?.version ?? 'unknown',
      isNodeLink: Boolean(info?.isNodelink ?? info?.isNodeLink ?? info),
      sourceManagers: Array.isArray(info?.sourceManagers) ? info.sourceManagers : [],
    };
  } catch (error) {
    const isAbort = error?.name === 'AbortError';
    return {
      ok: false,
      reachable: false,
      authenticated: false,
      status: null,
      error: isAbort
        ? `Timed out connecting to NodeLink at ${baseUrl} after ${timeoutMs}ms.`
        : `Could not connect to NodeLink at ${baseUrl}: ${error instanceof Error ? error.message : 'Network error'}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs complete deployment pre-flight checks cleanly without exposing secrets.
 * @param {{ skipNodeLink?: boolean, envSource?: Record<string, string | undefined>, fetchImpl?: typeof fetch }} [options]
 */
export async function runHealthCheck({ skipNodeLink = false, envSource, fetchImpl = fetch } = {}) {
  const nodeCheck = checkNodeVersion();
  const env = loadEnv(envSource);
  const sqliteCheck = checkSqliteDatabase(env.DATABASE_PATH);

  const nodeLinkCheck = skipNodeLink
    ? { ok: true, skipped: true }
    : await probeNodeLink({
        host: env.NODELINK_HOST,
        port: env.NODELINK_PORT,
        password: env.NODELINK_PASSWORD,
        secure: env.NODELINK_SECURE,
        fetchImpl,
      });

  const ok = Boolean(nodeCheck.ok && sqliteCheck.ok && nodeLinkCheck.ok);

  return {
    ok,
    node: nodeCheck,
    env: {
      ok: true,
      nodeEnv: env.NODE_ENV,
      prefix: env.BOT_PREFIX,
      hasOwnerId: Boolean(env.BOT_OWNER_ID),
      hasDevGuildId: Boolean(env.DEV_GUILD_ID),
    },
    sqlite: sqliteCheck,
    nodeLink: nodeLinkCheck,
  };
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  const skipNodeLink = process.argv.includes('--skip-nodelink');
  try {
    const result = await runHealthCheck({ skipNodeLink });
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) {
      process.exit(1);
    }
  } catch (error) {
    console.error('Health check failed:', error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
