import { AppError } from '../utils/errors.js';

function validateSnowflake(rawId, label = 'ID') {
  const clean = String(rawId ?? '').trim();
  if (!/^\d{17,20}$/.test(clean)) {
    throw new AppError(`Provide a valid Discord ${label}.`, { code: 'INVALID_SNOWFLAKE' });
  }
  return clean;
}

/**
 * Manages global user No Prefix access, per-guild No Prefix access,
 * and permanent global access for the configured bot owner.
 */
export class NoPrefixService {
  /**
   * @param {{
   *   noPrefixRepo: import('../database/repositories/noPrefixRepository.js').NoPrefixRepository,
   *   botOwnerId?: string
   * }} deps
   */
  constructor({ noPrefixRepo, botOwnerId }) {
    this.repo = noPrefixRepo;
    this.botOwnerId = botOwnerId ? String(botOwnerId).trim() : '';
    /** @type {Set<string>} */
    this.userIds = new Set(this.repo.listUsers().map((u) => u.userId));
    /** @type {Map<string, string>} */
    this.guildMap = new Map(this.repo.listGuilds().map((g) => [g.guildId, g.guildName]));
  }

  /**
   * Returns true if the user can invoke commands without prefix in the given guild.
   * Bot owner always has permanent No Prefix access across every server.
   * @param {string | undefined} userId
   * @param {string | undefined} guildId
   */
  hasNoPrefix(userId, guildId) {
    if (!userId) return false;
    if (this.botOwnerId && userId === this.botOwnerId) {
      return true;
    }
    if (this.userIds.has(userId)) {
      return true;
    }
    if (guildId && this.guildMap.has(guildId)) {
      return true;
    }
    return false;
  }

  hasUserExact(userId) {
    return this.userIds.has(userId);
  }

  hasGuildExact(guildId) {
    return this.guildMap.has(guildId);
  }

  addUser(rawUserId, addedBy = null) {
    const userId = validateSnowflake(rawUserId, 'user mention or user ID');
    const result = this.repo.addUser(userId, addedBy);
    this.userIds.add(userId);
    return result;
  }

  removeUser(rawUserId) {
    const userId = validateSnowflake(rawUserId, 'user mention or user ID');
    const removed = this.repo.removeUser(userId);
    this.userIds.delete(userId);
    return { removed, userId };
  }

  addGuild(rawGuildId, rawGuildName, addedBy = null) {
    const guildId = validateSnowflake(rawGuildId, 'guild ID');
    const guildName = String(rawGuildName ?? '').trim().slice(0, 100);
    if (!guildName) {
      throw new AppError('Provide both `<guild id>` and `<guild name>`.', {
        code: 'MISSING_GUILD_NAME',
      });
    }
    const result = this.repo.addGuild(guildId, guildName, addedBy);
    this.guildMap.set(guildId, guildName);
    return result;
  }

  removeGuild(rawGuildId) {
    const guildId = validateSnowflake(rawGuildId, 'guild ID');
    const guildName = this.guildMap.get(guildId) ?? null;
    const removed = this.repo.removeGuild(guildId);
    this.guildMap.delete(guildId);
    return { removed, guildId, guildName };
  }

  listUsers() {
    return this.repo.listUsers();
  }

  listGuilds() {
    return this.repo.listGuilds();
  }
}
