import {
  AudioPlayerStatus,
  NoSubscriberBehavior,
  VoiceConnectionStatus,
  createAudioPlayer,
  entersState,
  joinVoiceChannel,
} from '@discordjs/voice';
import { DEFAULTS } from '../../config/defaults.js';
import {
  createFfmpegAudioResource,
  getAutoplayRecommendation,
} from './extractors.js';

const MAX_PREVIOUS_TRACKS = 20;

export class LocalQueue {
  constructor() {
    /** @type {Array<Record<string, any>>} */
    this.tracks = [];
  }

  get size() {
    return this.tracks.length;
  }

  add(items) {
    if (Array.isArray(items)) {
      this.tracks.push(...items);
    } else if (items) {
      this.tracks.push(items);
    }
  }

  get(index) {
    return this.tracks[index];
  }

  remove(index) {
    if (index < 0 || index >= this.tracks.length) return null;
    return this.tracks.splice(index, 1)[0] ?? null;
  }

  move(fromIndex, toIndex) {
    if (
      fromIndex < 0 ||
      fromIndex >= this.tracks.length ||
      toIndex < 0 ||
      toIndex >= this.tracks.length
    ) {
      return false;
    }
    const [item] = this.tracks.splice(fromIndex, 1);
    this.tracks.splice(toIndex, 0, item);
    return true;
  }

  clear() {
    this.tracks.length = 0;
  }

  jump(index) {
    if (index < 0 || index >= this.tracks.length) return false;
    this.tracks.splice(0, index);
    return true;
  }

  shuffle() {
    for (let i = this.tracks.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.tracks[i], this.tracks[j]] = [this.tracks[j], this.tracks[i]];
    }
  }
}

/**
 * Single-server in-process guild audio player backed by @discordjs/voice and FFmpeg.
 */
export class LocalPlayer {
  /**
   * @param {{
   *   manager: import('./localManager.js').LocalManager,
   *   guildId: string,
   *   voiceChannelId: string,
   *   textChannelId: string,
   *   volume?: number,
   *   autoPlay?: boolean,
   *   loop?: 'off' | 'track' | 'queue',
   *   createResourceFn?: typeof createFfmpegAudioResource,
   *   getRecommendationFn?: typeof getAutoplayRecommendation,
   *   logger?: import('pino').Logger
   * }} opts
   */
  constructor(opts) {
    this.manager = opts.manager;
    this.guildId = opts.guildId;
    this.voiceChannelId = opts.voiceChannelId;
    this.textChannelId = opts.textChannelId;
    this.volume = Math.max(0, Math.min(100, Number(opts.volume ?? DEFAULTS.DEFAULT_VOLUME)));
    this.autoPlay = Boolean(opts.autoPlay);
    this.loop = opts.loop ?? 'off';
    this.logger = opts.logger;
    this.createResourceFn = opts.createResourceFn ?? createFfmpegAudioResource;
    this.getRecommendationFn = opts.getRecommendationFn ?? getAutoplayRecommendation;

    this.queue = new LocalQueue();
    /** @type {Array<Record<string, any>>} */
    this.previous = [];
    this.current = null;
    this.playing = false;
    this.paused = false;
    this.connected = false;
    this.destroyed = false;

    this._seekOffsetMs = 0;
    this._playStartedAt = 0;
    this._pausedElapsedMs = 0;
    this._activeFilter = 'reset';
    this._activeResource = null;
    this._activeCleanup = null;
    this._suppressNextIdle = false;
    this._playSerial = 0;

    this.connection = null;
    this.audioPlayer = createAudioPlayer({
      behaviors: {
        noSubscriber: NoSubscriberBehavior.Pause,
      },
    });

    this._bindAudioPlayerEvents();

    this.filters = {
      _pending: 'reset',
      clear: () => {
        this.filters._pending = 'reset';
      },
      enable: (preset) => {
        this.filters._pending = String(preset || 'reset');
      },
      apply: async () => {
        const nextPreset = this.filters._pending;
        this._activeFilter = nextPreset;
        if (this.current) {
          await this._startTrackAt(this.current, this.position);
        }
      },
    };
  }

  get position() {
    if (!this.current) return 0;
    if (this.paused) {
      return Math.max(0, this._seekOffsetMs + this._pausedElapsedMs);
    }
    if (this.playing && this._playStartedAt > 0) {
      return Math.max(0, this._seekOffsetMs + (Date.now() - this._playStartedAt));
    }
    return Math.max(0, this._seekOffsetMs);
  }

  setTextChannelId(channelId) {
    this.textChannelId = channelId;
  }

  setVoiceChannelId(channelId) {
    this.voiceChannelId = channelId;
  }

  setVolume(rawVolume) {
    const clamped = Math.max(0, Math.min(100, Math.round(Number(rawVolume))));
    this.volume = clamped;
    this._activeResource?.volume?.setVolume(clamped / 100);
    return clamped;
  }

  setLoop(mode) {
    if (['off', 'track', 'queue'].includes(mode)) {
      this.loop = mode;
    }
    return this.loop;
  }

  setAutoPlay(enabled) {
    this.autoPlay = Boolean(enabled);
    return this.autoPlay;
  }

  shuffle() {
    this.queue.shuffle();
  }

  _pushPrevious(track) {
    if (!track) return;
    this.previous.push(track);
    if (this.previous.length > MAX_PREVIOUS_TRACKS) {
      this.previous.shift();
    }
  }

  _cleanupStream() {
    if (this._activeCleanup) {
      try {
        this._activeCleanup();
      } catch {
        // Ignore cleanup failures
      }
      this._activeCleanup = null;
    }
    this._activeResource = null;
  }

  _bindAudioPlayerEvents() {
    this.audioPlayer.on(AudioPlayerStatus.Idle, () => {
      if (this._suppressNextIdle) {
        this._suppressNextIdle = false;
        return;
      }
      void this._handleNaturalTrackEnd();
    });

    this.audioPlayer.on('error', (error) => {
      const failedTrack = this.current;
      this.logger?.warn(
        { err: error, guildId: this.guildId, title: failedTrack?.title },
        'AudioPlayer stream error',
      );
      this._cleanupStream();
      this.playing = false;
      this.paused = false;
      this.current = null;
      this.manager.emit('trackException', this, failedTrack, {
        severity: 'COMMON',
        message: error?.message || 'Audio playback error',
      });
      void this._advanceNextTrack(failedTrack);
    });
  }

  async connect() {
    if (this.destroyed) return false;
    if (this.connected && this.connection) return true;

    const guild = this.manager.client?.guilds?.cache?.get(this.guildId);
    if (!guild?.voiceAdapterCreator) {
      throw new Error(`Missing voiceAdapterCreator for guild ${this.guildId}`);
    }

    const connection = joinVoiceChannel({
      channelId: this.voiceChannelId,
      guildId: this.guildId,
      adapterCreator: guild.voiceAdapterCreator,
      selfDeaf: true,
      selfMute: false,
    });

    this.connection = connection;
    connection.subscribe(this.audioPlayer);

    connection.on('stateChange', (_oldState, newState) => {
      if (newState.status === VoiceConnectionStatus.Disconnected) {
        void (async () => {
          try {
            await Promise.race([
              entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
              entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
            ]);
          } catch {
            if (!this.destroyed) {
              this.manager.emit('playerDisconnected', this);
              await this.destroy('Voice connection disconnected');
            }
          }
        })();
      }
    });

    await entersState(connection, VoiceConnectionStatus.Ready, 15_000);
    this.connected = true;
    return true;
  }

  async _startTrackAt(track, seekMs = 0) {
    const serial = ++this._playSerial;
    this._suppressNextIdle = true;
    this.audioPlayer.stop(true);
    this._cleanupStream();

    this.current = track;
    this._seekOffsetMs = Math.max(0, Number(seekMs) || 0);
    this._pausedElapsedMs = 0;

    try {
      const { resource, cleanup } = await this.createResourceFn({
        track,
        seekMs: this._seekOffsetMs,
        filterPreset: this._activeFilter,
        volume: this.volume,
        logger: this.logger,
      });

      if (this.destroyed || serial !== this._playSerial) {
        cleanup();
        return false;
      }

      this._activeResource = resource;
      this._activeCleanup = cleanup;
      this._suppressNextIdle = false;
      this._playStartedAt = Date.now();
      this.playing = true;
      this.paused = false;

      this.audioPlayer.play(resource);
      return true;
    } catch (error) {
      this._suppressNextIdle = false;
      this.playing = false;
      this.paused = false;
      this.current = null;
      this.manager.emit('trackException', this, track, {
        severity: 'COMMON',
        message: error?.message || 'Failed to start track stream',
      });
      await this._advanceNextTrack(track);
      return false;
    }
  }

  async play(options = {}) {
    if (this.destroyed) return false;
    const explicitTrack = options?.track ?? null;

    if (explicitTrack) {
      if (this.current) {
        this._pushPrevious(this.current);
      }
      const started = await this._startTrackAt(explicitTrack, 0);
      if (started) {
        this.manager.emit('trackStart', this, explicitTrack);
      }
      return started;
    }

    const next = this.queue.tracks.shift() ?? null;
    if (!next) return false;

    const started = await this._startTrackAt(next, 0);
    if (started) {
      this.manager.emit('trackStart', this, next);
    }
    return started;
  }

  async _handleNaturalTrackEnd() {
    const finished = this.current;
    this._cleanupStream();
    this.playing = false;
    this.paused = false;
    this.current = null;

    if (finished) {
      this.manager.emit('trackEnd', this, finished, 'finished');
    }

    await this._advanceNextTrack(finished);
  }

  async _advanceNextTrack(finished) {
    if (this.destroyed) return;

    if (finished) {
      if (this.loop === 'track') {
        const restarted = await this._startTrackAt(finished, 0);
        if (restarted) {
          this.manager.emit('trackStart', this, finished);
        }
        return;
      }

      this._pushPrevious(finished);
      if (this.loop === 'queue') {
        this.queue.add(finished);
      }
    }

    if (this.queue.size > 0) {
      await this.play();
      return;
    }

    if (this.autoPlay && finished) {
      const seen = new Set([
        finished.identifier,
        ...this.previous.map((t) => t?.identifier).filter(Boolean),
      ]);
      const rec = await this.getRecommendationFn(finished, seen);
      if (rec && !this.destroyed && this.queue.size === 0) {
        this.manager.emit('autoPlayed', this, rec);
        const started = await this._startTrackAt(rec, 0);
        if (started) {
          this.manager.emit('trackStart', this, rec);
        }
        return;
      }
    }

    this.manager.emit('queueEnd', this);
  }

  async pause() {
    if (!this.current || this.paused) return false;
    this._pausedElapsedMs = Math.max(0, Date.now() - this._playStartedAt);
    this.paused = true;
    this.playing = false;
    return this.audioPlayer.pause(true);
  }

  async resume() {
    if (!this.current || !this.paused) return false;
    this._playStartedAt = Date.now() - this._pausedElapsedMs;
    this.paused = false;
    this.playing = true;
    return this.audioPlayer.unpause();
  }

  async skip() {
    const skipped = this.current;
    if (!skipped) return false;

    this._suppressNextIdle = true;
    this.audioPlayer.stop(true);
    this._cleanupStream();
    this.playing = false;
    this.paused = false;
    this.current = null;

    this.manager.emit('trackEnd', this, skipped, 'skipped');
    this._pushPrevious(skipped);
    if (this.loop === 'queue') {
      this.queue.add(skipped);
    }

    if (this.queue.size > 0) {
      await this.play();
      return true;
    }

    if (this.autoPlay) {
      const seen = new Set([
        skipped.identifier,
        ...this.previous.map((t) => t?.identifier).filter(Boolean),
      ]);
      const rec = await this.getRecommendationFn(skipped, seen);
      if (rec && !this.destroyed) {
        this.manager.emit('autoPlayed', this, rec);
        const started = await this._startTrackAt(rec, 0);
        if (started) {
          this.manager.emit('trackStart', this, rec);
        }
        return true;
      }
    }

    this.manager.emit('queueEnd', this);
    return true;
  }

  async stop() {
    this._suppressNextIdle = true;
    this.audioPlayer.stop(true);
    this._cleanupStream();
    this.current = null;
    this.playing = false;
    this.paused = false;
    this._seekOffsetMs = 0;
    this._pausedElapsedMs = 0;
    return true;
  }

  async seek(positionMs) {
    if (!this.current) return false;
    return this._startTrackAt(this.current, positionMs);
  }

  async back() {
    if (this.previous.length === 0) return false;
    const prevTrack = this.previous.pop();
    if (!prevTrack) return false;

    if (this.current) {
      this.queue.tracks.unshift(this.current);
    }
    const started = await this._startTrackAt(prevTrack, 0);
    if (started) {
      this.manager.emit('trackStart', this, prevTrack);
    }
    return started;
  }

  async destroy(reason = 'Destroyed') {
    if (this.destroyed) return;
    this.destroyed = true;
    this._suppressNextIdle = true;
    try {
      this.audioPlayer.stop(true);
    } catch {
      // Ignore stop error on teardown
    }
    this._cleanupStream();
    try {
      this.connection?.destroy();
    } catch {
      // Ignore disconnect error on teardown
    }
    this.connection = null;
    this.connected = false;
    this.playing = false;
    this.paused = false;
    this.current = null;
    this.manager.players.delete(this.guildId);
    this.manager.emit('playerDestroy', this, reason);
  }
}
