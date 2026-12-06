import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ffmpegStaticPath from 'ffmpeg-static';
import { loadEnv } from '../src/config/env.js';
import { SqliteConnection } from '../src/database/connection.js';

/**
 * Checks whether the current Node.js runtime meets minimum semver requirements (Node 20.18+).
 * @param {string} [versionStr]
 * @param {[number, number, number]} [minimum]
 */
export function checkNodeVersion(versionStr = process.versions.node, minimum = [20, 18, 0]) {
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
 * Verifies SQLite connectivity and reports driver + applied migrations cleanly.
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
        driver: conn.driver,
        existed,
        migrated: false,
        appliedMigrations: 0,
      };
    }

    const row = conn.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get();
    return {
      ok: true,
      driver: conn.driver,
      existed,
      migrated: true,
      appliedMigrations: Number(row?.count ?? 0),
    };
  } finally {
    conn.close();
  }
}

/**
 * Verifies single-server in-process audio dependencies (FFmpeg binary, @discordjs/voice, DAVE).
 */
export async function checkAudioSubsystem() {
  const ffmpegAvailable = Boolean(ffmpegStaticPath && fs.existsSync(ffmpegStaticPath));
  let voiceLoaded = false;
  let daveLoaded = false;

  try {
    await import('@discordjs/voice');
    voiceLoaded = true;
  } catch {
    voiceLoaded = false;
  }

  try {
    await import('@snazzah/davey');
    daveLoaded = true;
  } catch {
    daveLoaded = false;
  }

  return {
    ok: ffmpegAvailable && voiceLoaded && daveLoaded,
    mode: 'single-server',
    ffmpegAvailable,
    voiceLoaded,
    daveLoaded,
  };
}

/**
 * Runs complete single-server deployment pre-flight checks cleanly without exposing secrets.
 * @param {{ envSource?: Record<string, string | undefined> }} [options]
 */
export async function runHealthCheck({ envSource } = {}) {
  const nodeCheck = checkNodeVersion();
  const env = loadEnv(envSource);
  const sqliteCheck = checkSqliteDatabase(env.DATABASE_PATH);
  const audioCheck = await checkAudioSubsystem();

  const ok = Boolean(nodeCheck.ok && sqliteCheck.ok && audioCheck.ok);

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
    audio: audioCheck,
  };
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  try {
    const result = await runHealthCheck();
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) {
      process.exit(1);
    }
  } catch (error) {
    console.error('Health check failed:', error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
