import { DEFAULTS } from '../../config/defaults.js';
import { AppError } from '../utils/errors.js';

/**
 * Manages per-guild configuration defaults, DJ roles, and feature toggles in SQLite.
 */
export class SettingsService {
  /**
   * @param {{
   *   guildSettingsRepo: import('../database/repositories/guildSettingsRepository.js').GuildSettingsRepository,
   *   defaults?: {
   *     defaultVolume?: number,
   *     maxQueueSize?: number,
   *     idleDisconnectMinutes?: number
   *   }
   * }} deps
   */
  constructor({ guildSettingsRepo, defaults = {} }) {
    this.repo = guildSettingsRepo;
    this.defaults = {
      defaultVolume: defaults.defaultVolume ?? DEFAULTS.DEFAULT_VOLUME,
      maxQueueSize: defaults.maxQueueSize ?? DEFAULTS.MAX_QUEUE_SIZE,
      idleDisconnectMinutes: defaults.idleDisconnectMinutes ?? DEFAULTS.IDLE_DISCONNECT_MINUTES,
    };
  }

  /**
   * Returns persisted settings for a guild, or resolved defaults if none saved.
   * @param {string} guildId
   */
  getSettings(guildId) {
    return this.repo.getOrDefault(guildId, this.defaults);
  }

  addDjRole(guildId, roleId) {
    const cleanId = String(roleId ?? '').trim();
    if (!/^\d{17,20}$/.test(cleanId)) {
      throw new AppError('Provide a valid role mention or role ID.', { code: 'INVALID_ROLE_ID' });
    }
    const current = this.getSettings(guildId);
    if (current.djRoleIds.includes(cleanId)) {
      return { settings: current, added: false };
    }
    if (current.djRoleIds.length >= 10) {
      throw new AppError('A server can have at most 10 configured DJ roles.', {
        code: 'DJ_ROLE_LIMIT',
      });
    }
    const updated = this.repo.upsert(guildId, {
      djRoleIds: [...current.djRoleIds, cleanId],
    });
    return { settings: updated, added: true };
  }

  removeDjRole(guildId, roleId) {
    const cleanId = String(roleId ?? '').trim();
    if (!/^\d{17,20}$/.test(cleanId)) {
      throw new AppError('Provide a valid role mention or role ID.', { code: 'INVALID_ROLE_ID' });
    }
    const current = this.getSettings(guildId);
    if (!current.djRoleIds.includes(cleanId)) {
      return { settings: current, removed: false };
    }
    const updated = this.repo.upsert(guildId, {
      djRoleIds: current.djRoleIds.filter((id) => id !== cleanId),
    });
    return { settings: updated, removed: true };
  }

  setDefaultVolume(guildId, rawVolume) {
    const num = Number(rawVolume);
    if (
      rawVolume === undefined ||
      String(rawVolume).trim() === '' ||
      !Number.isInteger(num) ||
      num < DEFAULTS.MIN_VOLUME ||
      num > DEFAULTS.MAX_VOLUME
    ) {
      throw new AppError(
        `Default volume must be a whole number between ${DEFAULTS.MIN_VOLUME} and ${DEFAULTS.MAX_VOLUME}.`,
        { code: 'INVALID_VOLUME' },
      );
    }
    return this.repo.upsert(guildId, { defaultVolume: num });
  }

  setQueueLimit(guildId, rawLimit) {
    const num = Number(rawLimit);
    if (
      rawLimit === undefined ||
      String(rawLimit).trim() === '' ||
      !Number.isInteger(num) ||
      num < 1 ||
      num > 1000
    ) {
      throw new AppError('Queue limit must be a whole number between 1 and 1000.', {
        code: 'INVALID_QUEUE_LIMIT',
      });
    }
    return this.repo.upsert(guildId, { maxQueueSize: num });
  }

  setIdleTimeout(guildId, rawMinutes) {
    const num = Number(rawMinutes);
    if (
      rawMinutes === undefined ||
      String(rawMinutes).trim() === '' ||
      !Number.isInteger(num) ||
      num < 1 ||
      num > 1440
    ) {
      throw new AppError('Idle timeout must be a whole number between 1 and 1440 minutes.', {
        code: 'INVALID_IDLE_TIMEOUT',
      });
    }
    return this.repo.upsert(guildId, { idleDisconnectMinutes: num });
  }

  setRequestChannel(guildId, channelIdOrNull) {
    if (channelIdOrNull !== null) {
      const cleanId = String(channelIdOrNull).trim();
      if (!/^\d{17,20}$/.test(cleanId)) {
        throw new AppError('Provide a valid text channel mention/ID or `clear`.', {
          code: 'INVALID_CHANNEL',
        });
      }
      return this.repo.upsert(guildId, { requestChannelId: cleanId });
    }
    return this.repo.upsert(guildId, { requestChannelId: null });
  }

  setAutoplayDefault(guildId, enabled) {
    return this.repo.upsert(guildId, { autoplayDefault: Boolean(enabled) });
  }

  setRequesterCanControl(guildId, enabled) {
    return this.repo.upsert(guildId, { requesterCanControl: Boolean(enabled) });
  }

  setDjOnly(guildId, enabled) {
    const current = this.getSettings(guildId);
    return this.repo.upsert(guildId, {
      featureToggles: {
        ...(current.featureToggles ?? {}),
        djOnly: Boolean(enabled),
      },
    });
  }

  resetSettings(guildId) {
    this.repo.reset(guildId);
    return this.getSettings(guildId);
  }
}
