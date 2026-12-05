import { Connectors, Manager } from 'moonlink.js';
import { DEFAULTS } from '../../config/defaults.js';

/**
 * Builds a Moonlink node configuration object from validated environment settings.
 * @param {Readonly<Record<string, unknown>>} env
 */
export function buildNodeConfig(env) {
  return {
    identifier: String(env.NODELINK_IDENTIFIER ?? DEFAULTS.NODELINK_IDENTIFIER),
    host: String(env.NODELINK_HOST ?? DEFAULTS.NODELINK_HOST),
    port: Number(env.NODELINK_PORT ?? DEFAULTS.NODELINK_PORT),
    password: String(env.NODELINK_PASSWORD),
    secure: Boolean(env.NODELINK_SECURE),
    retryAmount: DEFAULTS.NODELINK_RETRY_AMOUNT,
    retryDelay: DEFAULTS.NODELINK_RETRY_DELAY_MS,
  };
}

/**
 * Creates the Moonlink Manager and binds the Discord.js connector before client.login().
 * @param {{ client: import('discord.js').Client, env: Readonly<Record<string, unknown>> }} deps
 * @returns {{ manager: import('moonlink.js').Manager, nodeConfig: ReturnType<typeof buildNodeConfig> }}
 */
export function createAudioManager({ client, env }) {
  const nodeConfig = buildNodeConfig(env);

  const manager = new Manager({
    nodes: [nodeConfig],
    options: {
      database: { type: 'memory' },
      defaultPlayer: {
        volume: Number(env.DEFAULT_VOLUME ?? DEFAULTS.DEFAULT_VOLUME),
        autoPlay: false,
        autoLeave: false,
        selfDeaf: true,
        historySize: 20,
      },
      search: {
        defaultPlatform: 'youtube',
        resultLimit: 5,
        playlistLoadLimit: Number(env.MAX_QUEUE_SIZE ?? DEFAULTS.MAX_QUEUE_SIZE),
      },
      queue: {
        maxSize: Number(env.MAX_QUEUE_SIZE ?? DEFAULTS.MAX_QUEUE_SIZE),
        historyLimit: 20,
      },
      playerDestruction: {
        autoDestroyOnIdle: false,
        idleTimeout: Number(env.IDLE_DISCONNECT_MINUTES ?? DEFAULTS.IDLE_DISCONNECT_MINUTES) * 60_000,
      },
      trackHandling: {
        autoSkipOnError: false,
        skipStuckTracks: false,
        trackStuckThreshold: 20_000,
        retryFailedTracks: true,
        maxRetryAttempts: 1,
      },
      playerHealth: {
        checkInterval: 30_000,
        silenceTimeout: 120_000,
        autoRecover: false,
      },
      node: {
        retryAmount: DEFAULTS.NODELINK_RETRY_AMOUNT,
        retryDelay: DEFAULTS.NODELINK_RETRY_DELAY_MS,
      },
    },
  });

  manager.use(new Connectors.DiscordJs(), client);

  return { manager, nodeConfig };
}
