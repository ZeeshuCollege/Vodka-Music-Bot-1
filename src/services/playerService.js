import { DEFAULTS } from '../../config/defaults.js';
import {
  requireBotVoicePermissions,
  requireSameVoiceChannel,
  requireUserVoiceChannel,
} from '../permissions/requireVoiceChannel.js';
import { AppError } from '../utils/errors.js';

/**
 * Manages per-guild player serialization locks, voice/player preconditions,
 * 24/7 mode state, and idle disconnect timers.
 */
export class PlayerService {
  /**
   * @param {{
   *   audioAdapter: import('../audio/audioAdapter.js').AudioAdapter,
   *   defaultVolume?: number,
   *   idleDisconnectMinutes?: number,
   *   logger?: import('pino').Logger
   * }} deps
   */
  constructor({
    audioAdapter,
    guildSettingsRepo,
    settingsService,
    defaultVolume = DEFAULTS.DEFAULT_VOLUME,
    idleDisconnectMinutes = DEFAULTS.IDLE_DISCONNECT_MINUTES,
    logger,
  }) {
    this.audioAdapter = audioAdapter;
    this.guildSettingsRepo = guildSettingsRepo;
    this.settingsService = settingsService;
    this.defaultVolume = defaultVolume;
    this.idleDisconnectMs = Math.max(1, Number(idleDisconnectMinutes)) * 60_000;
    this.logger = logger;
    /** @type {Map<string, Promise<unknown>>} */
    this.guildLocks = new Map();
    /** @type {Set<string>} */
    this.twentyFourSevenGuilds = new Set(
      guildSettingsRepo ? guildSettingsRepo.listTwentyFourSevenGuildIds() : [],
    );
    /** @type {Map<string, ReturnType<typeof setTimeout>>} */
    this.idleTimers = new Map();
  }

  /**
   * Returns effective guild settings from SettingsService or repository fallback.
   * @param {string} guildId
   */
  getGuildSettings(guildId) {
    const fallbackIdleMinutes = Math.max(1, Math.round(this.idleDisconnectMs / 60_000));
    if (this.settingsService) {
      return this.settingsService.getSettings(guildId);
    }
    if (this.guildSettingsRepo) {
      return this.guildSettingsRepo.getOrDefault(guildId, {
        defaultVolume: this.defaultVolume,
        idleDisconnectMinutes: fallbackIdleMinutes,
      });
    }
    return {
      guildId,
      djRoleIds: [],
      defaultVolume: this.defaultVolume,
      maxQueueSize: DEFAULTS.MAX_QUEUE_SIZE,
      idleDisconnectMinutes: fallbackIdleMinutes,
      requestChannelId: null,
      autoplayDefault: false,
      twentyFourSeven: this.isTwentyFourSeven(guildId),
      requesterCanControl: true,
      featureToggles: {},
    };
  }

  /**
   * Serializes state-mutating player operations per guild to prevent race conditions.
   * @template T
   * @param {string} guildId
   * @param {() => Promise<T>} task
   * @returns {Promise<T>}
   */
  async withGuildLock(guildId, task) {
    const previous = this.guildLocks.get(guildId) ?? Promise.resolve();
    const run = previous.catch(() => {}).then(task);
    const tail = run.catch(() => {});
    this.guildLocks.set(guildId, tail);

    try {
      return await run;
    } finally {
      if (this.guildLocks.get(guildId) === tail) {
        this.guildLocks.delete(guildId);
      }
    }
  }

  /**
   * Returns whether 24/7 voice mode is enabled for a guild.
   * @param {string} guildId
   */
  isTwentyFourSeven(guildId) {
    return this.twentyFourSevenGuilds.has(guildId);
  }

  /**
   * Enables or disables 24/7 voice mode for a guild.
   * @param {string} guildId
   * @param {boolean} enabled
   * @param {{ persist?: boolean }} [options]
   */
  setTwentyFourSeven(guildId, enabled, { persist = true } = {}) {
    if (persist && this.guildSettingsRepo) {
      this.guildSettingsRepo.upsert(guildId, { twentyFourSeven: Boolean(enabled) });
    }

    if (enabled) {
      this.twentyFourSevenGuilds.add(guildId);
      this.cancelIdleDisconnect(guildId);
      return true;
    }

    this.twentyFourSevenGuilds.delete(guildId);
    const player = this.audioAdapter?.getPlayer(guildId);
    if (player && !player.playing && !player.paused && !player.current) {
      this.scheduleIdleDisconnect(guildId);
    }
    return false;
  }

  /**
   * Cancels any pending idle disconnect timer for a guild.
   * @param {string} guildId
   */
  cancelIdleDisconnect(guildId) {
    const timer = this.idleTimers.get(guildId);
    if (timer) {
      clearTimeout(timer);
      this.idleTimers.delete(guildId);
    }
  }

  /**
   * Schedules an idle disconnect if 24/7 mode is off for the guild.
   * @param {string} guildId
   */
  scheduleIdleDisconnect(guildId) {
    this.cancelIdleDisconnect(guildId);
    const settings = this.getGuildSettings(guildId);
    const configuredMinutes = Number(settings?.idleDisconnectMinutes);
    const timeoutMs =
      Number.isFinite(configuredMinutes) && configuredMinutes > 0
        ? configuredMinutes * 60_000
        : this.idleDisconnectMs;

    if (this.isTwentyFourSeven(guildId) || timeoutMs <= 0) {
      return false;
    }

    const timer = setTimeout(() => {
      this.idleTimers.delete(guildId);
      if (this.isTwentyFourSeven(guildId)) return;

      void this.withGuildLock(guildId, async () => {
        const player = this.audioAdapter?.getPlayer(guildId);
        if (!player || player.playing || player.paused || player.current) {
          return;
        }
        this.logger?.info({ guildId }, 'Idle disconnect timeout reached; destroying player');
        await this.audioAdapter.destroyPlayer(guildId, 'Idle disconnect timeout');
      });
    }, timeoutMs);

    if (typeof timer.unref === 'function') {
      timer.unref();
    }

    this.idleTimers.set(guildId, timer);
    return true;
  }

  /**
   * Clears all pending idle timers during shutdown.
   */
  shutdown() {
    for (const timer of this.idleTimers.values()) {
      clearTimeout(timer);
    }
    this.idleTimers.clear();
  }

  /**
   * Validates voice channel + permissions and returns a connected guild player.
   * @param {import('discord.js').Message | import('discord.js').Interaction} source
   */
  async ensurePlayerForMember(source) {
    if (!this.audioAdapter) {
      throw new AppError('Audio subsystem is not initialized.', { code: 'AUDIO_UNAVAILABLE' });
    }
    this.audioAdapter.requireReadyNode();

    const userVoiceChannel = requireUserVoiceChannel(source);
    const botMember = source.guild?.members?.me;
    requireBotVoicePermissions(userVoiceChannel, botMember);

    const botVoiceChannelId = botMember?.voice?.channelId ?? null;
    const existing = this.audioAdapter.getPlayer(source.guildId);
    requireSameVoiceChannel(userVoiceChannel, existing?.voiceChannelId ?? botVoiceChannelId);

    this.cancelIdleDisconnect(source.guildId);
    const settings = this.getGuildSettings(source.guildId);
    const isNewPlayer = !existing;

    const player = await this.audioAdapter.getOrCreatePlayer({
      guildId: source.guildId,
      voiceChannelId: userVoiceChannel.id,
      textChannelId: settings.requestChannelId ?? source.channelId,
      volume: settings.defaultVolume ?? this.defaultVolume,
    });

    if (isNewPlayer && settings.autoplayDefault && typeof player?.setAutoPlay === 'function') {
      player.setAutoPlay(true);
    }

    return player;
  }

  /**
   * Validates that an active guild player exists and the user is in the same voice channel.
   * @param {import('discord.js').Message | import('discord.js').Interaction} source
   */
  requireActivePlayerForMember(source) {
    if (!this.audioAdapter) {
      throw new AppError('Audio subsystem is not initialized.', { code: 'AUDIO_UNAVAILABLE' });
    }

    const userVoiceChannel = requireUserVoiceChannel(source);
    const player = this.audioAdapter.getPlayer(source.guildId);
    if (!player) {
      throw new AppError('Nothing is currently active in this server.', {
        code: 'NO_ACTIVE_PLAYER',
      });
    }

    const botVoiceChannelId = source.guild?.members?.me?.voice?.channelId ?? player.voiceChannelId;
    requireSameVoiceChannel(userVoiceChannel, botVoiceChannelId);

    return player;
  }

  /**
   * Cleans up stale player state when the bot is disconnected from voice.
   * Never auto-reconnects after deliberate removal/kick.
   * @param {string} guildId
   * @param {string} [reason]
   */
  async handleBotDisconnected(guildId, reason = 'Disconnected from voice channel') {
    this.cancelIdleDisconnect(guildId);
    return this.withGuildLock(guildId, async () => {
      return this.audioAdapter.destroyPlayer(guildId, reason);
    });
  }
}
