import crypto from 'node:crypto';
import { DEFAULTS } from '../../config/defaults.js';
import {
  assertValidSearchResult,
  validateAndClassifyQuery,
} from '../audio/sourceResolver.js';
import { parseSeekTimeToMs } from '../utils/duration.js';
import { AppError } from '../utils/errors.js';
import { requireDjPermission } from '../permissions/requireDj.js';
import { FILTER_PRESETS } from '../ui/components/nowPlayingView.js';

/**
 * Coordinates track search, queueing, and core playback controls.
 */
export class PlaybackService {
  /**
   * @param {{
   *   audioAdapter: import('../audio/audioAdapter.js').AudioAdapter,
   *   playerService: import('./playerService.js').PlayerService,
   *   nowPlayingController?: import('../ui/nowPlayingController.js').NowPlayingController,
   *   maxQueueSize?: number
   * }} deps
   */
  constructor({
    audioAdapter,
    playerService,
    nowPlayingController,
    settingsService,
    botOwnerId,
    maxQueueSize = DEFAULTS.MAX_QUEUE_SIZE,
  }) {
    this.audioAdapter = audioAdapter;
    this.playerService = playerService;
    this.nowPlayingController = nowPlayingController;
    this.settingsService = settingsService;
    this.botOwnerId = botOwnerId;
    this.maxQueueSize = maxQueueSize;
  }

  /**
   * Returns effective guild settings when SettingsService is configured.
   * @param {string} guildId
   */
  _getGuildSettings(guildId) {
    return this.settingsService ? this.settingsService.getSettings(guildId) : null;
  }

  /**
   * Enforces DJ / ManageGuild / Requester-own-track access when DJ rules are configured.
   * @param {import('discord.js').Message | import('discord.js').Interaction} source
   * @param {import('moonlink.js').Track | null} [targetTrack]
   */
  _enforceDj(source, targetTrack = null) {
    const settings = this._getGuildSettings(source?.guildId);
    if (settings) {
      requireDjPermission(source, settings, {
        botOwnerId: this.botOwnerId,
        targetTrack,
      });
    }
  }

  /**
   * Resolves a query or URL through the audio node without starting playback yet.
   * @param {{ query: string, source?: 'youtube' | 'youtubemusic', requester: unknown }} params
   */
  async resolveQuery({ query, source = 'youtube', requester }) {
    const classified = validateAndClassifyQuery(query, source);
    const result = await this.audioAdapter.search({
      query: classified.query,
      source: classified.source,
      requester,
    });
    assertValidSearchResult(result, classified.kind === 'url');
    return { classified, result };
  }

  /**
   * Queues one or more tracks onto the player while enforcing maxQueueSize,
   * and starts playback automatically if the player is currently idle.
   * @param {import('moonlink.js').Player} player
   * @param {import('moonlink.js').Track[]} tracks
   * @returns {Promise<{ addedCount: number, truncatedCount: number, started: boolean, firstTrack: import('moonlink.js').Track }>}
   */
  async enqueueTracks(player, tracks) {
    if (!tracks.length) {
      throw new AppError('No playable tracks were provided.', { code: 'NO_RESULTS' });
    }

    const maxQueueSize =
      this._getGuildSettings(player.guildId)?.maxQueueSize ?? this.maxQueueSize;
    const currentQueueSize = player.queue.size;
    const remainingCapacity = Math.max(0, maxQueueSize - currentQueueSize);
    if (remainingCapacity === 0) {
      throw new AppError(
        `The queue is full (limit: ${maxQueueSize} upcoming tracks). Remove or skip tracks first.`,
        { code: 'QUEUE_FULL' },
      );
    }

    const accepted = tracks.slice(0, remainingCapacity);
    const truncatedCount = tracks.length - accepted.length;

    for (const track of accepted) {
      if (!track.userData || typeof track.userData !== 'object') {
        track.userData = {};
      }
      track.userData.queueItemId = crypto.randomBytes(6).toString('hex');
    }

    player.queue.add(accepted);

    let started = false;
    if (!player.playing && !player.paused && !player.current) {
      started = await player.play();
    } else if (player.current && this.nowPlayingController) {
      void this.nowPlayingController.sendOrUpdate(player);
    }

    return {
      addedCount: accepted.length,
      truncatedCount,
      started,
      firstTrack: accepted[0],
      queueItemId: accepted[0]?.userData?.queueItemId ?? null,
    };
  }

  /**
   * Plays a URL, playlist, or top search match for `,play`.
   * @param {{ message: import('discord.js').Message, query: string, source?: 'youtube' | 'youtubemusic' }} params
   */
  async playQuery({ message, query, source = 'youtube' }) {
    const requester = {
      id: message.author.id,
      tag: message.author.tag,
      username: message.author.username,
    };

    const { result } = await this.resolveQuery({ query, source, requester });

    return this.playerService.withGuildLock(message.guildId, async () => {
      const player = await this.playerService.ensurePlayerForMember(message);

      if (result.isPlaylist || result.loadType === 'playlist') {
        const outcome = await this.enqueueTracks(player, result.tracks);
        return {
          kind: 'playlist',
          playlistName: result.playlistInfo?.name || 'Playlist',
          ...outcome,
        };
      }

      const track = result.tracks[0];
      const outcome = await this.enqueueTracks(player, [track]);
      return {
        kind: 'track',
        track,
        positionInQueue: outcome.started ? 0 : player.queue.size,
        ...outcome,
      };
    });
  }

  /**
   * Queues a specific track chosen from a search result menu.
   * @param {{ interaction: import('discord.js').StringSelectMenuInteraction, track: import('moonlink.js').Track }} params
   */
  async playSelectedTrack({ interaction, track }) {
    return this.playerService.withGuildLock(interaction.guildId, async () => {
      const player = await this.playerService.ensurePlayerForMember(interaction);
      const outcome = await this.enqueueTracks(player, [track]);
      return {
        kind: 'track',
        track,
        positionInQueue: outcome.started ? 0 : player.queue.size,
        ...outcome,
      };
    });
  }

  /**
   * Pauses current playback.
   * @param {import('discord.js').Message} message
   */
  async pause(message) {
    return this.playerService.withGuildLock(message.guildId, async () => {
      const player = this.playerService.requireActivePlayerForMember(message);
      this._enforceDj(message, player.current);
      if (!player.current) {
        throw new AppError('Nothing is currently playing.', { code: 'NOTHING_PLAYING' });
      }
      if (player.paused) {
        throw new AppError('Playback is already paused.', { code: 'ALREADY_PAUSED' });
      }
      await player.pause();
      if (this.nowPlayingController) {
        void this.nowPlayingController.sendOrUpdate(player);
      }
      return player.current;
    });
  }

  /**
   * Resumes paused playback.
   * @param {import('discord.js').Message} message
   */
  async resume(message) {
    return this.playerService.withGuildLock(message.guildId, async () => {
      const player = this.playerService.requireActivePlayerForMember(message);
      this._enforceDj(message, player.current);
      if (!player.current) {
        throw new AppError('Nothing is currently loaded to resume.', { code: 'NOTHING_PLAYING' });
      }
      if (!player.paused) {
        throw new AppError('Playback is already playing.', { code: 'NOT_PAUSED' });
      }
      await player.resume();
      if (this.nowPlayingController) {
        void this.nowPlayingController.sendOrUpdate(player);
      }
      return player.current;
    });
  }

  /**
   * Skips the current track cleanly.
   * @param {import('discord.js').Message} message
   */
  async skip(message) {
    return this.playerService.withGuildLock(message.guildId, async () => {
      const player = this.playerService.requireActivePlayerForMember(message);
      this._enforceDj(message, player.current);
      if (!player.current) {
        throw new AppError('Nothing is currently playing to skip.', { code: 'NOTHING_PLAYING' });
      }
      const skipped = player.current;
      await player.skip();
      return skipped;
    });
  }

  /**
   * Stops playback and clears the upcoming queue while keeping the player idle in voice.
   * @param {import('discord.js').Message} message
   */
  async stop(message) {
    return this.playerService.withGuildLock(message.guildId, async () => {
      const player = this.playerService.requireActivePlayerForMember(message);
      this._enforceDj(message, player.queue.size === 0 ? player.current : null);
      const clearedCount = player.queue.size;
      const hadTrack = Boolean(player.current);
      player.queue.clear();
      if (hadTrack || player.playing || player.paused) {
        await player.stop();
      }
      this.playerService.scheduleIdleDisconnect(message.guildId);
      return { clearedCount, hadTrack };
    });
  }

  /**
   * Disconnects the player and releases voice resources.
   * @param {import('discord.js').Message} message
   */
  async leave(message) {
    return this.playerService.withGuildLock(message.guildId, async () => {
      this.playerService.requireActivePlayerForMember(message);
      this._enforceDj(message);
      await this.audioAdapter.destroyPlayer(message.guildId, 'Leave command');
      return true;
    });
  }

  /**
   * Validates and sets player volume strictly within [0, 100].
   * @param {import('discord.js').Message} message
   * @param {string | number} rawVolume
   */
  async setVolume(message, rawVolume) {
    const parsed = Number(rawVolume);
    if (
      rawVolume === undefined ||
      rawVolume === '' ||
      !Number.isFinite(parsed) ||
      !Number.isInteger(parsed)
    ) {
      throw new AppError(
        `Provide a whole number volume between ${DEFAULTS.MIN_VOLUME} and ${DEFAULTS.MAX_VOLUME}.`,
        { code: 'INVALID_VOLUME' },
      );
    }

    if (parsed < DEFAULTS.MIN_VOLUME || parsed > DEFAULTS.MAX_VOLUME) {
      throw new AppError(
        `Volume must be between ${DEFAULTS.MIN_VOLUME} and ${DEFAULTS.MAX_VOLUME}.`,
        { code: 'VOLUME_OUT_OF_RANGE' },
      );
    }

    return this.playerService.withGuildLock(message.guildId, async () => {
      const player = this.playerService.requireActivePlayerForMember(message);
      this._enforceDj(message);
      player.setVolume(parsed);
      if (player.current && this.nowPlayingController) {
        void this.nowPlayingController.sendOrUpdate(player);
      }
      return parsed;
    });
  }

  /**
   * Validates seek time against the current track and seeks to that position.
   * @param {import('discord.js').Message} message
   * @param {string} rawTime
   */
  async seek(message, rawTime) {
    const positionMs = parseSeekTimeToMs(rawTime);

    return this.playerService.withGuildLock(message.guildId, async () => {
      const player = this.playerService.requireActivePlayerForMember(message);
      const track = player.current;
      this._enforceDj(message, track);
      if (!track) {
        throw new AppError('Nothing is currently playing to seek.', { code: 'NOTHING_PLAYING' });
      }
      if (!track.isSeekable || track.isStream) {
        throw new AppError('This track or live stream does not support seeking.', {
          code: 'NOT_SEEKABLE',
        });
      }
      if (track.duration > 0 && positionMs >= track.duration) {
        throw new AppError('Seek position must be shorter than the track duration.', {
          code: 'SEEK_OUT_OF_BOUNDS',
        });
      }
      await player.seek(positionMs);
      if (this.nowPlayingController) {
        void this.nowPlayingController.sendOrUpdate(player);
      }
      return { track, positionMs };
    });
  }

  /**
   * Enables, disables, or toggles autoplay for the guild player.
   * @param {import('discord.js').Message} message
   * @param {string} [rawToggle]
   */
  async setAutoplay(message, rawToggle) {
    let desired = null;
    if (rawToggle !== undefined && String(rawToggle).trim() !== '') {
      const normalized = String(rawToggle).trim().toLowerCase();
      if (['on', 'true', 'enable', 'enabled'].includes(normalized)) desired = true;
      else if (['off', 'false', 'disable', 'disabled'].includes(normalized)) desired = false;
      else {
        throw new AppError('Usage: `,autoplay [on|off]`.', { code: 'INVALID_TOGGLE' });
      }
    }

    return this.playerService.withGuildLock(message.guildId, async () => {
      const player = this.playerService.requireActivePlayerForMember(message);
      this._enforceDj(message);
      const next = desired === null ? !player.autoPlay : desired;
      player.setAutoPlay(next);
      return next;
    });
  }

  /**
   * Applies a single validated audio filter preset or resets all filters.
   * Prevents stacking incompatible/expensive filters.
   * @param {import('discord.js').Message} message
   * @param {string} rawPreset
   */
  async setFilter(message, rawPreset) {
    const presetInput = String(rawPreset ?? '').trim().toLowerCase();
    const validIds = new Set(FILTER_PRESETS.map((p) => p.id));

    const normalized =
      presetInput === 'off' || presetInput === 'clear' ? 'reset' : presetInput;

    if (!validIds.has(normalized)) {
      throw new AppError(
        `Unknown filter \`${presetInput}\`. Run \`,filter\` to view supported filters or \`,filter reset\`.`,
        { code: 'INVALID_FILTER' },
      );
    }

    return this.playerService.withGuildLock(message.guildId, async () => {
      const player = this.playerService.requireActivePlayerForMember(message);
      this._enforceDj(message, player.current);
      if (!player.current) {
        throw new AppError('Start playing a track before applying audio filters.', {
          code: 'NOTHING_PLAYING',
        });
      }

      try {
        player.filters.clear();
        if (normalized !== 'reset') {
          player.filters.enable(normalized);
        }
        await player.filters.apply();
      } catch (error) {
        throw new AppError(
          'The audio server could not apply that filter to the current track.',
          { code: 'FILTER_UNSUPPORTED', cause: error },
        );
      }

      if (this.nowPlayingController) {
        void this.nowPlayingController.sendOrUpdate(player);
      }

      const matched = FILTER_PRESETS.find((p) => p.id === normalized);
      return { id: normalized, label: matched?.label ?? normalized };
    });
  }
}
