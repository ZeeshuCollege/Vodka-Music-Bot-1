import { getEnvWarnings, loadEnv } from './config/env.js';
import { createLogger } from './utils/logger.js';
import { createClient } from './bot/createClient.js';
import { loadCommands } from './commands/index.js';
import { registerEvents } from './bot/registerEvents.js';
import { createAudioManager } from './audio/createManager.js';
import { registerNodeEvents } from './audio/nodeEvents.js';
import { registerPlayerEvents } from './audio/playerEvents.js';
import { AudioAdapter } from './audio/audioAdapter.js';
import { PlayerService } from './services/playerService.js';
import { PlaybackService } from './services/playbackService.js';
import { QueueService } from './services/queueService.js';
import { PlaylistService } from './services/playlistService.js';
import { RecoveryService } from './services/recoveryService.js';
import { SettingsService } from './services/settingsService.js';
import { NoPrefixService } from './services/noPrefixService.js';
import { CooldownManager } from './utils/cooldowns.js';
import { SearchSessionStore } from './interactions/selects/searchSelect.js';
import { NowPlayingController } from './ui/nowPlayingController.js';
import { SqliteConnection } from './database/connection.js';
import { runMigrations } from './database/migrate.js';
import { PersonalRepository } from './database/repositories/personalRepository.js';
import { PlaylistRepository } from './database/repositories/playlistRepository.js';
import { GuildSettingsRepository } from './database/repositories/guildSettingsRepository.js';
import { QueueSnapshotRepository } from './database/repositories/queueSnapshotRepository.js';
import { NoPrefixRepository } from './database/repositories/noPrefixRepository.js';

let isShuttingDown = false;

async function main() {
  const startedAt = Date.now();

  let env;
  try {
    env = loadEnv();
  } catch (error) {
    // Safe fallback before logger is initialized: env validation error never includes secret values
    console.error(error instanceof Error ? error.message : 'Environment validation failed.');
    process.exit(1);
  }

  const logger = createLogger({
    level: env.LOG_LEVEL,
    nodeEnv: env.NODE_ENV,
  });

  for (const warning of getEnvWarnings(env)) {
    logger.warn(warning);
  }

  const dbConnection = new SqliteConnection(env.DATABASE_PATH);
  const migrationResult = runMigrations(dbConnection, { logger });
  logger.info(
    { dbPath: env.DATABASE_PATH, appliedMigrations: migrationResult.applied },
    'SQLite database initialized',
  );

  const personalRepo = new PersonalRepository(dbConnection);
  const playlistRepo = new PlaylistRepository(dbConnection);
  const guildSettingsRepo = new GuildSettingsRepository(dbConnection);
  const snapshotRepo = new QueueSnapshotRepository(dbConnection);
  const noPrefixRepo = new NoPrefixRepository(dbConnection);
  const noPrefixService = new NoPrefixService({
    noPrefixRepo,
    botOwnerId: env.BOT_OWNER_ID,
  });
  const settingsService = new SettingsService({
    guildSettingsRepo,
    defaults: {
      defaultVolume: env.DEFAULT_VOLUME,
      maxQueueSize: env.MAX_QUEUE_SIZE,
      idleDisconnectMinutes: env.IDLE_DISCONNECT_MINUTES,
    },
  });

  const getDatabaseStatus = () => {
    try {
      const row = dbConnection.db
        .prepare('SELECT COUNT(*) AS count FROM schema_migrations')
        .get();
      return { connected: true, appliedMigrations: Number(row?.count ?? 0) };
    } catch {
      return { connected: false, appliedMigrations: 0 };
    }
  };

  const client = createClient();
  const nowPlayingController = new NowPlayingController({ client, logger });

  const { manager, nodeConfig } = createAudioManager({ client, env });

  let recoveryService;
  const nodeEvents = registerNodeEvents(manager, {
    logger,
    nodeConfig,
    isShuttingDown: () => isShuttingDown,
    onNodeReady: () => {
      if (client.isReady() && recoveryService) {
        void recoveryService.recoverOnReady({ client });
      }
    },
  });

  const audioAdapter = new AudioAdapter({
    manager,
    logger,
    clearRecoveryTimers: nodeEvents.clearAllRecoveryTimers,
    setShuttingDown: (value) => {
      isShuttingDown = value;
    },
  });
  const playerService = new PlayerService({
    audioAdapter,
    guildSettingsRepo,
    settingsService,
    defaultVolume: env.DEFAULT_VOLUME,
    idleDisconnectMinutes: env.IDLE_DISCONNECT_MINUTES,
    logger,
  });
  recoveryService = new RecoveryService({
    snapshotRepo,
    audioAdapter,
    logger,
  });

  registerPlayerEvents(manager, {
    client,
    logger,
    nowPlayingController,
    playerService,
    recoveryService,
  });

  const playbackService = new PlaybackService({
    audioAdapter,
    playerService,
    nowPlayingController,
    settingsService,
    botOwnerId: env.BOT_OWNER_ID,
    maxQueueSize: env.MAX_QUEUE_SIZE,
  });
  const queueService = new QueueService({
    audioAdapter,
    playerService,
    nowPlayingController,
    settingsService,
    botOwnerId: env.BOT_OWNER_ID,
  });
  const playlistService = new PlaylistService({
    playlistRepo,
    audioAdapter,
    playbackService,
    playerService,
  });
  const cooldownManager = new CooldownManager();
  const searchStore = new SearchSessionStore();

  /**
   * Gracefully shuts down timers, audio adapter, SQLite, Discord client, and logger.
   * @param {string} signal
   * @param {number} [exitCode]
   */
  async function shutdown(signal, exitCode = 0) {
    if (isShuttingDown) return;
    isShuttingDown = true;

    logger.info({ signal }, 'Shutting down Vodka Music 1');
    searchStore.clear();
    cooldownManager.clear();
    playerService.shutdown();
    nowPlayingController.shutdown();

    try {
      recoveryService.persistAllActivePlayers();
    } catch (error) {
      logger.warn({ err: error }, 'Error persisting active queue snapshots');
    }

    try {
      await audioAdapter.shutdown();
    } catch (error) {
      logger.error({ err: error }, 'Error while shutting down audio adapter');
      exitCode = 1;
    }

    try {
      dbConnection.close();
    } catch (error) {
      logger.warn({ err: error }, 'Error closing SQLite database');
    }

    try {
      await client.destroy();
    } catch (error) {
      logger.error({ err: error }, 'Error while destroying Discord client');
      exitCode = 1;
    }

    if (typeof logger.flush === 'function') {
      logger.flush();
    }
    process.exit(exitCode);
  }

  process.once('SIGINT', () => void shutdown('SIGINT', 0));
  process.once('SIGTERM', () => void shutdown('SIGTERM', 0));

  process.on('unhandledRejection', (reason) => {
    const message = reason instanceof Error ? reason.message : String(reason ?? '');
    const stack = reason instanceof Error ? String(reason.stack ?? '') : '';
    const isMoonlinkRestError =
      (reason?.name === 'RestError' || message.includes('Server responded with status')) &&
      stack.includes('moonlink.js');

    if (isMoonlinkRestError) {
      logger.error({ err: reason }, 'Recovered from unhandled Moonlink REST rejection');
      return;
    }

    logger.fatal({ err: reason }, 'Unhandled promise rejection; exiting safely');
    void shutdown('unhandledRejection', 1);
  });

  process.on('uncaughtException', (error) => {
    logger.fatal({ err: error }, 'Uncaught exception; exiting safely');
    void shutdown('uncaughtException', 1);
  });

  const loadedCommands = await loadCommands(client);
  logger.info({ commands: loadedCommands }, 'Loaded prefix commands');

  registerEvents(client, {
    env,
    logger,
    audioAdapter,
    playerService,
    playbackService,
    queueService,
    playlistService,
    settingsService,
    noPrefixService,
    recoveryService,
    personalRepo,
    getDatabaseStatus,
    cooldownManager,
    searchStore,
    nowPlayingController,
    startedAt,
  });

  logger.info('Logging into Discord Gateway');
  await client.login(env.DISCORD_TOKEN);
}

main().catch((error) => {
  console.error('Fatal startup error:', error instanceof Error ? error.message : String(error));
  process.exit(1);
});
