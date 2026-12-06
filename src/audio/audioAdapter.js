import { getFfmpegPath } from './extractors.js';
import { translateSourceError } from './sourceResolver.js';

/**
 * Isolates the in-process @discordjs/voice + FFmpeg manager behind an application adapter
 * so commands and services remain decoupled from voice transport internals.
 */
export class AudioAdapter {
  /**
   * @param {{
   *   manager: import('./localManager.js').LocalManager,
   *   logger: import('pino').Logger,
   *   setShuttingDown?: (value: boolean) => void
   * }} deps
   */
  constructor({ manager, logger, setShuttingDown }) {
    this.manager = manager;
    this.logger = logger;
    this.setShuttingDown = setShuttingDown ?? (() => {});
    this.isShutdown = false;
  }

  /**
   * Ensures the local audio engine is ready (always true unless shut down).
   */
  requireReadyNode() {
    if (this.isShutdown || !this.manager?.initialized) {
      throw translateSourceError(new Error('Audio subsystem is not ready'));
    }
    return {
      identifier: 'in-process',
      state: 'READY',
      connected: true,
    };
  }

  /**
   * Searches or resolves a track/playlist locally.
   * @param {{ query: string, source?: string, requester?: unknown }} options
   */
  async search({ query, source = 'youtube', requester }) {
    this.requireReadyNode();
    try {
      return await this.manager.search({ query, source, requester });
    } catch (error) {
      throw translateSourceError(error);
    }
  }

  /**
   * Returns an existing guild player if present and not destroyed.
   * @param {string} guildId
   */
  getPlayer(guildId) {
    const player = this.manager.players.get(guildId);
    if (!player || player.destroyed) return null;
    return player;
  }

  /**
   * Retrieves an active guild player or creates and joins voice.
   * @param {{
   *   guildId: string,
   *   voiceChannelId: string,
   *   textChannelId: string,
   *   volume?: number
   * }} options
   */
  async getOrCreatePlayer({ guildId, voiceChannelId, textChannelId, volume }) {
    this.requireReadyNode();

    const existing = this.getPlayer(guildId);
    if (existing) {
      if (textChannelId && existing.textChannelId !== textChannelId) {
        existing.setTextChannelId(textChannelId);
      }
      return existing;
    }

    const player = this.manager.createPlayer({
      guildId,
      voiceChannelId,
      textChannelId,
      volume,
    });

    if (!player.connected) {
      await player.connect();
    }

    return player;
  }

  /**
   * Destroys a guild player cleanly if present.
   * @param {string} guildId
   * @param {string} [reason]
   */
  async destroyPlayer(guildId, reason = 'User requested disconnect') {
    const player = this.getPlayer(guildId);
    if (!player) return false;
    await player.destroy(reason);
    return true;
  }

  /**
   * Returns true when the local audio engine is initialized and not shut down.
   */
  isReady() {
    return !this.isShutdown && Boolean(this.manager?.initialized);
  }

  /**
   * Summarizes overall audio readiness for health checks and diagnostic commands.
   */
  getStatusSnapshot() {
    const players = this.manager?.players?.all ?? [];
    const playingCount = players.filter((p) => p.playing && !p.paused).length;
    const ffmpegAvailable = Boolean(getFfmpegPath());

    return {
      mode: 'single-server',
      engine: '@discordjs/voice + ffmpeg-static + innertube',
      initialized: Boolean(this.manager?.initialized),
      ready: this.isReady() && ffmpegAvailable,
      ffmpegAvailable,
      activePlayers: players.length,
      playingPlayers: playingCount,
    };
  }

  /**
   * Gracefully shuts down all active guild voice players.
   */
  async shutdown() {
    if (this.isShutdown) return;
    this.isShutdown = true;
    this.setShuttingDown(true);

    if (typeof this.manager?.shutdown === 'function') {
      try {
        await this.manager.shutdown();
      } catch (error) {
        this.logger.warn({ err: error }, 'Error shutting down local audio manager');
      }
    }
  }
}
