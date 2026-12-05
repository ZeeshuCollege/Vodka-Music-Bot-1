import { buildNowPlayingMessage } from './components/nowPlayingView.js';

const PROGRESS_INTERVAL_MS = 20_000;

/**
 * Manages the active Now Playing Components v2 message per guild.
 * Sends a fresh card (and deletes the previous card) when a new song starts,
 * and edits the current card in-place for progress ticks and control updates.
 */
export class NowPlayingController {
  /**
   * @param {{
   *   client: import('discord.js').Client,
   *   logger: import('pino').Logger,
   *   progressIntervalMs?: number,
   *   buildMessage?: typeof buildNowPlayingMessage
   * }} deps
   */
  constructor({
    client,
    logger,
    progressIntervalMs = PROGRESS_INTERVAL_MS,
    buildMessage = buildNowPlayingMessage,
  }) {
    this.client = client;
    this.logger = logger;
    this.progressIntervalMs = progressIntervalMs;
    this.buildMessage = buildMessage;
    /** @type {Map<string, { message: import('discord.js').Message | null, trackKey: string | null, timer: ReturnType<typeof setInterval> | null, updating: boolean }>} */
    this.guilds = new Map();
  }

  /**
   * Builds an identity key for comparing whether the same track instance is playing.
   * @param {import('moonlink.js').Track} track
   */
  static getTrackKey(track) {
    return `${track?.encoded ?? track?.identifier ?? track?.title ?? 'unknown'}:${track?.userData?.queueItemId ?? ''}`;
  }

  /**
   * Stops the progress refresh timer for a guild while preserving the last message reference
   * so a subsequent song can still delete the previous card.
   * @param {string} guildId
   */
  stopTimer(guildId) {
    const state = this.guilds.get(guildId);
    if (!state) return;
    if (state.timer) {
      clearInterval(state.timer);
      state.timer = null;
    }
    state.trackKey = null;
  }

  /**
   * Clears the refresh timer and message tracking for a guild.
   * @param {string} guildId
   */
  clearGuild(guildId) {
    const state = this.guilds.get(guildId);
    if (!state) return;
    if (state.timer) {
      clearInterval(state.timer);
    }
    this.guilds.delete(guildId);
  }

  /**
   * Clears all timers across guilds during graceful shutdown.
   */
  shutdown() {
    for (const guildId of [...this.guilds.keys()]) {
      this.clearGuild(guildId);
    }
  }

  /**
   * Resolves a sendable channel for the player.
   * @param {string | undefined} channelId
   */
  async resolveChannel(channelId) {
    if (!channelId) return null;
    try {
      const channel =
        this.client.channels.cache.get(channelId) ??
        (await this.client.channels.fetch(channelId));
      return channel?.isSendable?.() ? channel : null;
    } catch {
      return null;
    }
  }

  /**
   * Sends a fresh Now Playing card (deleting the previous card) when a new track starts,
   * or edits the active card in-place when updating the current track.
   * @param {import('moonlink.js').Player} player
   * @param {import('moonlink.js').Track | null} [explicitTrack]
   * @param {{ forceNew?: boolean }} [options]
   */
  async sendOrUpdate(player, explicitTrack, options = {}) {
    if (!player || player.destroyed) return null;
    const track = explicitTrack ?? player.current;
    if (!track) return null;

    let state = this.guilds.get(player.guildId);
    if (!state) {
      state = { message: null, trackKey: null, timer: null, updating: false };
      this.guilds.set(player.guildId, state);
    }

    if (state.updating) return state.message;
    state.updating = true;

    try {
      const trackKey = NowPlayingController.getTrackKey(track);
      const isNewSong = Boolean(options.forceNew) || state.trackKey !== trackKey;

      const payload = await this.buildMessage({
        guildId: player.guildId,
        player,
        track,
      });

      if (state.message && !isNewSong) {
        try {
          state.message = await state.message.edit(payload);
          this.ensureTimer(player, state);
          return state.message;
        } catch (error) {
          // 10008 = Unknown Message (deleted by user/mod) -> recreate below
          if (error?.code !== 10008) {
            this.logger.warn(
              { err: error, guildId: player.guildId },
              'Failed to edit Now Playing message',
            );
            return state.message;
          }
          state.message = null;
        }
      }

      if (state.message && isNewSong) {
        const previousMessage = state.message;
        state.message = null;
        try {
          if (typeof previousMessage.delete === 'function') {
            await previousMessage.delete();
          }
        } catch (error) {
          if (error?.code !== 10008) {
            this.logger.debug(
              { err: error, guildId: player.guildId },
              'Could not delete previous Now Playing card',
            );
          }
        }
      }

      const channel = await this.resolveChannel(player.textChannelId);
      if (!channel) return null;

      state.message = await channel.send(payload);
      state.trackKey = trackKey;
      this.ensureTimer(player, state);
      return state.message;
    } catch (error) {
      this.logger.warn(
        { err: error, guildId: player.guildId },
        'Failed to render or send Now Playing card',
      );
      return null;
    } finally {
      state.updating = false;
    }
  }

  /**
   * Starts a modest interval to refresh the progress bar while playing.
   * @param {import('moonlink.js').Player} player
   * @param {{ message: import('discord.js').Message | null, timer: ReturnType<typeof setInterval> | null }} state
   */
  ensureTimer(player, state) {
    if (state.timer) return;

    state.timer = setInterval(() => {
      if (player.destroyed || !player.current) {
        this.clearGuild(player.guildId);
        return;
      }
      if (!player.playing || player.paused) {
        return;
      }
      void this.sendOrUpdate(player);
    }, this.progressIntervalMs);

    if (typeof state.timer.unref === 'function') {
      state.timer.unref();
    }
  }
}
