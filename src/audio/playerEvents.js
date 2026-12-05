/**
 * Sends a brief non-fatal notice to the player's bound text channel when sendable.
 * @param {import('discord.js').Client} client
 * @param {string | undefined} channelId
 * @param {import('pino').Logger} logger
 * @param {string | import('discord.js').MessageCreateOptions} payload
 */
async function notifyTextChannel(client, channelId, logger, payload) {
  if (!channelId) return;
  try {
    const channel = client.channels.cache.get(channelId) ?? (await client.channels.fetch(channelId));
    if (channel && channel.isSendable?.()) {
      await channel.send(typeof payload === 'string' ? { content: payload } : payload);
    }
  } catch (error) {
    logger.debug({ err: error, channelId }, 'Could not send player event message');
  }
}

/**
 * Registers Moonlink player and track lifecycle events once.
 * Note: Moonlink's Node#handleTrackEnd automatically advances player.queue,
 * so this module observes/notifies/cleans up without double-advancing.
 * @param {import('moonlink.js').Manager} manager
 * @param {{
 *   client: import('discord.js').Client,
 *   logger: import('pino').Logger,
 *   nowPlayingController?: import('../ui/nowPlayingController.js').NowPlayingController
 * }} deps
 */
export function registerPlayerEvents(
  manager,
  { client, logger, nowPlayingController, playerService, recoveryService },
) {
  manager.on('playerCreate', (player) => {
    logger.info({ guildId: player.guildId, voiceChannelId: player.voiceChannelId }, 'Player created');
  });

  manager.on('playerDestroy', (player, reason) => {
    logger.info({ guildId: player.guildId, reason: reason ?? 'none' }, 'Player destroyed');
    playerService?.cancelIdleDisconnect(player.guildId);
    nowPlayingController?.clearGuild(player.guildId);
    if (reason && !String(reason).toLowerCase().includes('shutdown')) {
      recoveryService?.clearSnapshot(player.guildId);
    }
  });

  manager.on('playerDisconnected', (player) => {
    logger.warn({ guildId: player.guildId }, 'Player disconnected from voice');
    playerService?.cancelIdleDisconnect(player.guildId);
    nowPlayingController?.clearGuild(player.guildId);
  });

  manager.on('socketClosed', (player, code, reason, byRemote) => {
    logger.warn(
      { guildId: player.guildId, code, reason: reason || 'none', byRemote },
      'Voice WebSocket closed',
    );
  });

  manager.on('trackStart', (player, track) => {
    playerService?.cancelIdleDisconnect(player.guildId);
    logger.info(
      {
        guildId: player.guildId,
        title: track.title,
        source: track.sourceName,
        durationMs: track.duration,
      },
      'Track started',
    );

    if (recoveryService) {
      try {
        recoveryService.persistPlayer(player);
      } catch (error) {
        logger.debug({ err: error, guildId: player.guildId }, 'Failed to persist queue snapshot');
      }
    }

    if (nowPlayingController) {
      void nowPlayingController.sendOrUpdate(player, track, { forceNew: true });
    }
  });

  manager.on('autoPlayed', (player, nextTrack) => {
    logger.info(
      { guildId: player.guildId, title: nextTrack?.title },
      'Autoplay queued next track',
    );
  });

  manager.on('trackEnd', (player, track, reason) => {
    logger.debug(
      { guildId: player.guildId, title: track?.title, reason },
      'Track ended',
    );
  });

  manager.on('trackException', (player, track, exception) => {
    logger.warn(
      {
        guildId: player.guildId,
        title: track?.title,
        severity: exception?.severity,
        message: exception?.message,
      },
      'Track playback exception',
    );

    const title = track?.title ? `**${track.title}**` : 'The current track';
    void notifyTextChannel(
      client,
      player.textChannelId,
      logger,
      `Failed to play ${title}. Skipping to the next track if available.`,
    );
  });

  manager.on('trackStuck', (player, track, thresholdMs) => {
    logger.warn(
      { guildId: player.guildId, title: track?.title, thresholdMs },
      'Track stuck threshold exceeded',
    );
  });

  manager.on('queueEnd', (player) => {
    logger.info({ guildId: player.guildId, autoPlay: Boolean(player.autoPlay) }, 'Queue finished');
    nowPlayingController?.stopTimer(player.guildId);
    recoveryService?.clearSnapshot(player.guildId);

    const is247 = playerService?.isTwentyFourSeven(player.guildId) ?? false;
    if (!is247) {
      playerService?.scheduleIdleDisconnect(player.guildId);
    }

    const message = player.autoPlay
      ? 'Autoplay could not find another recommendation and stopped cleanly.'
      : is247
        ? 'Queue finished. Staying in voice because **24/7 mode** is enabled.'
        : 'Queue finished. Add more tracks or I will leave after being idle.';

    void notifyTextChannel(client, player.textChannelId, logger, message);
  });
}
