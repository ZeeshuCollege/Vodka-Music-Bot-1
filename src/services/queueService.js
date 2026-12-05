import { DEFAULTS } from '../../config/defaults.js';
import { requireDjPermission } from '../permissions/requireDj.js';
import { AppError } from '../utils/errors.js';

const LOOP_MODES = ['off', 'track', 'queue'];

const LOOP_ALIASES = Object.freeze({
  off: 'off',
  none: 'off',
  disable: 'off',
  track: 'track',
  song: 'track',
  one: 'track',
  single: 'track',
  queue: 'queue',
  all: 'queue',
});

/**
 * Parses a 1-based integer position within [1, maxPosition].
 * @param {string | number | undefined} raw
 * @param {number} maxPosition
 * @param {string} [label]
 * @returns {number}
 */
export function parseQueuePosition(raw, maxPosition, label = 'position') {
  if (maxPosition <= 0) {
    throw new AppError('There are no upcoming tracks in the queue.', { code: 'QUEUE_EMPTY' });
  }
  const str = typeof raw === 'number' ? String(raw) : String(raw ?? '').trim();
  if (!/^\d+$/.test(str)) {
    throw new AppError(`Provide a valid 1-based ${label} number (1–${maxPosition}).`, {
      code: 'INVALID_POSITION',
    });
  }
  const value = Number(str);
  if (!Number.isSafeInteger(value) || value < 1 || value > maxPosition) {
    throw new AppError(`Queue ${label} must be between 1 and ${maxPosition}.`, {
      code: 'POSITION_OUT_OF_RANGE',
    });
  }
  return value;
}

/**
 * Atomic queue management service wrapping PlayerService and AudioAdapter.
 */
export class QueueService {
  /**
   * @param {{
   *   audioAdapter: import('../audio/audioAdapter.js').AudioAdapter,
   *   playerService: import('./playerService.js').PlayerService,
   *   nowPlayingController?: import('../ui/nowPlayingController.js').NowPlayingController,
   *   pageSize?: number,
   *   clearConfirmThreshold?: number
   * }} deps
   */
  constructor({
    audioAdapter,
    playerService,
    nowPlayingController,
    settingsService,
    botOwnerId,
    pageSize = DEFAULTS.QUEUE_PAGE_SIZE,
    clearConfirmThreshold = DEFAULTS.CLEAR_CONFIRM_THRESHOLD,
  }) {
    this.audioAdapter = audioAdapter;
    this.playerService = playerService;
    this.nowPlayingController = nowPlayingController;
    this.settingsService = settingsService;
    this.botOwnerId = botOwnerId;
    this.pageSize = pageSize;
    this.clearConfirmThreshold = clearConfirmThreshold;
  }

  /**
   * Enforces DJ / ManageGuild / Requester-own-track permissions when guild DJ rules apply.
   * @param {import('discord.js').Message | import('discord.js').Interaction} source
   * @param {import('moonlink.js').Track | null} [targetTrack]
   */
  _enforceDj(source, targetTrack = null) {
    if (!this.settingsService) return;
    const settings = this.settingsService.getSettings(source?.guildId);
    requireDjPermission(source, settings, {
      botOwnerId: this.botOwnerId,
      targetTrack,
    });
  }

  /**
   * Builds a paginated snapshot of the current player's queue.
   * @param {string} guildId
   * @param {number} [requestedPage]
   */
  getQueuePage(guildId, requestedPage = 1) {
    const player = this.audioAdapter.getPlayer(guildId);
    if (!player || (!player.current && player.queue.size === 0)) {
      throw new AppError('The queue is currently empty.', { code: 'QUEUE_EMPTY' });
    }

    const tracks = player.queue.tracks ?? [];
    const totalTracks = tracks.length;
    const totalPages = Math.max(1, Math.ceil(totalTracks / this.pageSize));
    const safePage = Math.max(1, Math.min(Number(requestedPage) || 1, totalPages));
    const startIdx = (safePage - 1) * this.pageSize;
    const pageTracks = tracks.slice(startIdx, startIdx + this.pageSize);

    const totalDurationMs = tracks.reduce(
      (sum, t) => sum + (t?.isStream ? 0 : Math.max(0, Number(t?.duration ?? 0))),
      0,
    );

    return {
      current: player.current,
      items: pageTracks.map((track, offset) => ({
        position: startIdx + offset + 1,
        track,
      })),
      page: safePage,
      totalPages,
      totalTracks,
      totalDurationMs,
      loop: player.loop || 'off',
      volume: player.volume ?? DEFAULTS.DEFAULT_VOLUME,
    };
  }

  /**
   * Shuffles upcoming tracks without changing the currently playing track.
   * @param {import('discord.js').Message} message
   */
  async shuffle(message) {
    return this.playerService.withGuildLock(message.guildId, async () => {
      const player = this.playerService.requireActivePlayerForMember(message);
      this._enforceDj(message);
      if (player.queue.size < 2) {
        throw new AppError('Need at least 2 upcoming tracks in the queue to shuffle.', {
          code: 'NOT_ENOUGH_TRACKS',
        });
      }
      player.shuffle();
      if (player.current && this.nowPlayingController) {
        void this.nowPlayingController.sendOrUpdate(player);
      }
      return player.queue.size;
    });
  }

  /**
   * Sets or cycles the guild player's loop mode ('off' | 'track' | 'queue').
   * @param {import('discord.js').Message} message
   * @param {string} [rawMode]
   */
  async setLoop(message, rawMode) {
    let targetMode = null;
    if (rawMode !== undefined && String(rawMode).trim() !== '') {
      const normalized = String(rawMode).trim().toLowerCase();
      targetMode = LOOP_ALIASES[normalized] ?? null;
      if (!targetMode) {
        throw new AppError('Invalid loop mode. Choose `off`, `track`, or `queue`.', {
          code: 'INVALID_LOOP_MODE',
        });
      }
    }

    return this.playerService.withGuildLock(message.guildId, async () => {
      const player = this.playerService.requireActivePlayerForMember(message);
      this._enforceDj(message);
      if (!targetMode) {
        const currentIdx = LOOP_MODES.indexOf(player.loop || 'off');
        targetMode = LOOP_MODES[(currentIdx + 1) % LOOP_MODES.length];
      }
      player.setLoop(targetMode);
      if (player.current && this.nowPlayingController) {
        void this.nowPlayingController.sendOrUpdate(player);
      }
      return targetMode;
    });
  }

  /**
   * Removes one upcoming track at a 1-based queue position.
   * @param {import('discord.js').Message} message
   * @param {string | number} rawPosition
   */
  async remove(message, rawPosition) {
    return this.playerService.withGuildLock(message.guildId, async () => {
      const player = this.playerService.requireActivePlayerForMember(message);
      const pos = parseQueuePosition(rawPosition, player.queue.size);
      const targetTrack =
        typeof player.queue.get === 'function'
          ? player.queue.get(pos - 1)
          : player.queue.tracks?.[pos - 1];
      this._enforceDj(message, targetTrack ?? null);
      const removed = player.queue.remove(pos - 1);
      if (!removed) {
        throw new AppError(`Could not remove track at position #${pos}.`, {
          code: 'REMOVE_FAILED',
        });
      }
      if (player.current && this.nowPlayingController) {
        void this.nowPlayingController.sendOrUpdate(player);
      }
      return { position: pos, track: removed };
    });
  }

  /**
   * Moves an upcoming track from one 1-based position to another.
   * @param {import('discord.js').Message} message
   * @param {string | number} rawFrom
   * @param {string | number} rawTo
   */
  async move(message, rawFrom, rawTo) {
    return this.playerService.withGuildLock(message.guildId, async () => {
      const player = this.playerService.requireActivePlayerForMember(message);
      const fromPos = parseQueuePosition(rawFrom, player.queue.size, 'source position');
      const toPos = parseQueuePosition(rawTo, player.queue.size, 'target position');

      const track = player.queue.get(fromPos - 1);
      if (!track) {
        throw new AppError(`No track found at position #${fromPos}.`, { code: 'TRACK_NOT_FOUND' });
      }
      this._enforceDj(message, track);

      if (fromPos !== toPos) {
        const moved = player.queue.move(fromPos - 1, toPos - 1);
        if (!moved) {
          throw new AppError('Could not move that track.', { code: 'MOVE_FAILED' });
        }
        if (player.current && this.nowPlayingController) {
          void this.nowPlayingController.sendOrUpdate(player);
        }
      }

      return { fromPos, toPos, track };
    });
  }

  /**
   * Clears all upcoming tracks (never removes the currently playing track).
   * @param {import('discord.js').Message | import('discord.js').ButtonInteraction} source
   */
  async clear(source) {
    return this.playerService.withGuildLock(source.guildId, async () => {
      const player = this.playerService.requireActivePlayerForMember(source);
      this._enforceDj(source);
      const count = player.queue.size;
      if (count === 0) {
        throw new AppError('There are no upcoming tracks to clear.', { code: 'QUEUE_EMPTY' });
      }
      player.queue.clear();
      if (player.current && this.nowPlayingController) {
        void this.nowPlayingController.sendOrUpdate(player);
      }
      return count;
    });
  }

  /**
   * Checks whether `,clear` requires confirmation due to queue length exceeding threshold.
   * @param {import('discord.js').Message} message
   */
  checkClearNeedsConfirmation(message) {
    const player = this.playerService.requireActivePlayerForMember(message);
    this._enforceDj(message);
    if (player.queue.size === 0) {
      throw new AppError('There are no upcoming tracks to clear.', { code: 'QUEUE_EMPTY' });
    }
    return {
      needsConfirmation: player.queue.size > this.clearConfirmThreshold,
      count: player.queue.size,
    };
  }

  /**
   * Returns to the previous track in player history.
   * @param {import('discord.js').Message} message
   */
  async back(message) {
    return this.playerService.withGuildLock(message.guildId, async () => {
      const player = this.playerService.requireActivePlayerForMember(message);
      this._enforceDj(message);
      if (!player.previous || player.previous.length === 0) {
        throw new AppError('There is no previous track in history yet.', {
          code: 'NO_PREVIOUS_TRACK',
        });
      }
      const previousTrack = player.previous[player.previous.length - 1];
      const ok = await player.back();
      if (!ok) {
        throw new AppError('Could not return to the previous track.', { code: 'BACK_FAILED' });
      }
      return previousTrack;
    });
  }

  /**
   * Skips ahead to a 1-based queue position, dropping tracks before it.
   * @param {import('discord.js').Message} message
   * @param {string | number} rawPosition
   */
  async jump(message, rawPosition) {
    return this.playerService.withGuildLock(message.guildId, async () => {
      const player = this.playerService.requireActivePlayerForMember(message);
      const pos = parseQueuePosition(rawPosition, player.queue.size);
      const targetTrack = player.queue.get(pos - 1);
      if (!targetTrack) {
        throw new AppError(`No track found at position #${pos}.`, { code: 'TRACK_NOT_FOUND' });
      }
      this._enforceDj(message, pos === 1 ? targetTrack : null);

      const jumped = player.queue.jump(pos - 1);
      if (!jumped) {
        throw new AppError(`Could not jump to position #${pos}.`, { code: 'JUMP_FAILED' });
      }

      await player.play();
      return { position: pos, track: targetTrack, skippedCount: pos - 1 };
    });
  }
}
