import { ActivityType, Events } from 'discord.js';
import { createCommandRouter } from './commandRouter.js';
import { createInteractionRouter } from './interactionRouter.js';

/**
 * Registers Discord client lifecycle, voice state, component, and command events once.
 * @param {import('discord.js').Client} client
 * @param {{
 *   env: Readonly<Record<string, unknown>>,
 *   logger: import('pino').Logger,
 *   audioAdapter?: import('../audio/audioAdapter.js').AudioAdapter,
 *   playerService?: import('../services/playerService.js').PlayerService,
 *   playbackService?: import('../services/playbackService.js').PlaybackService,
 *   searchStore?: import('../interactions/selects/searchSelect.js').SearchSessionStore,
 *   startedAt?: number
 * }} deps
 */
export function registerEvents(
  client,
  {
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
  },
) {
  const commandRouter = createCommandRouter({
    env,
    logger,
    audioAdapter,
    playerService,
    playbackService,
    queueService,
    playlistService,
    settingsService,
    noPrefixService,
    personalRepo,
    getDatabaseStatus,
    nowPlayingController,
    cooldownManager,
    searchStore,
    startedAt,
  });

  const interactionRouter = searchStore
    ? createInteractionRouter({
        searchStore,
        playbackService,
        queueService,
        audioAdapter,
        playerService,
        nowPlayingController,
        personalStore: personalRepo,
        settingsService,
        botOwnerId: env?.BOT_OWNER_ID,
        logger,
      })
    : null;

  client.once(Events.ClientReady, (readyClient) => {
    logger.info(
      {
        botTag: readyClient.user.tag,
        botId: readyClient.user.id,
        guildCount: readyClient.guilds.cache.size,
        prefix: env.BOT_PREFIX,
        commandCount: readyClient.commands.size,
      },
      'Discord client ready',
    );

    readyClient.user.setActivity(`${env.BOT_PREFIX}help`, {
      type: ActivityType.Listening,
    });

    if (audioAdapter?.isReady() && recoveryService) {
      void recoveryService.recoverOnReady({ client: readyClient });
    }
  });

  client.on(Events.MessageCreate, commandRouter);

  if (interactionRouter) {
    client.on(Events.InteractionCreate, interactionRouter);
  }

  if (playerService && audioAdapter) {
    client.on(Events.VoiceStateUpdate, (oldState, newState) => {
      const botId = client.user?.id;
      if (!botId) return;
      const memberId = oldState.id ?? newState.id;
      if (memberId !== botId) return;

      if (oldState.channelId && !newState.channelId) {
        logger.info({ guildId: oldState.guild.id }, 'Bot disconnected from voice channel; cleaning up player');
        void playerService.handleBotDisconnected(oldState.guild.id, 'Disconnected from voice channel');
      } else if (newState.channelId && oldState.channelId !== newState.channelId) {
        const player = audioAdapter.getPlayer(newState.guild.id);
        if (player) {
          player.setVoiceChannelId(newState.channelId);
        }
      }
    });
  }

  client.on(Events.Error, (error) => {
    logger.error({ err: error }, 'Discord client error');
  });

  client.on(Events.Warn, (warning) => {
    logger.warn({ warning }, 'Discord client warning');
  });
}
