/**
 * Bounded in-memory cooldown manager supporting per-user and per-guild limits.
 */
export class CooldownManager {
  /**
   * @param {{ maxEntries?: number, nowFn?: () => number }} [options]
   */
  constructor({ maxEntries = 5000, nowFn = Date.now } = {}) {
    this.maxEntries = maxEntries;
    this.nowFn = nowFn;
    /** @type {Map<string, number>} */
    this.expirations = new Map();
  }

  /**
   * Removes expired entries and enforces maxEntries bound.
   * @param {number} now
   */
  prune(now = this.nowFn()) {
    for (const [key, expiresAt] of this.expirations.entries()) {
      if (expiresAt <= now) {
        this.expirations.delete(key);
      }
    }
    while (this.expirations.size >= this.maxEntries) {
      const oldestKey = this.expirations.keys().next().value;
      if (!oldestKey) break;
      this.expirations.delete(oldestKey);
    }
  }

  /**
   * Checks and records cooldown for a command invocation.
   * Checks guild cooldown first, then per-user cooldown.
   * @param {{
   *   commandName: string,
   *   guildId?: string | null,
   *   userId?: string | null,
   *   userMs?: number,
   *   guildMs?: number
   * }} params
   * @returns {{ allowed: true } | { allowed: false, retryAfterMs: number, scope: 'user' | 'guild' }}
   */
  consume({ commandName, guildId, userId, userMs = 0, guildMs = 0 }) {
    const now = this.nowFn();
    this.prune(now);

    if (guildId && guildMs > 0) {
      const guildKey = `g:${commandName}:${guildId}`;
      const guildExpiresAt = this.expirations.get(guildKey) ?? 0;
      if (guildExpiresAt > now) {
        return {
          allowed: false,
          retryAfterMs: guildExpiresAt - now,
          scope: 'guild',
        };
      }
    }

    if (userId && userMs > 0) {
      const userKey = `u:${commandName}:${guildId ?? 'dm'}:${userId}`;
      const userExpiresAt = this.expirations.get(userKey) ?? 0;
      if (userExpiresAt > now) {
        return {
          allowed: false,
          retryAfterMs: userExpiresAt - now,
          scope: 'user',
        };
      }
    }

    if (guildId && guildMs > 0) {
      this.expirations.set(`g:${commandName}:${guildId}`, now + guildMs);
    }
    if (userId && userMs > 0) {
      this.expirations.set(`u:${commandName}:${guildId ?? 'dm'}:${userId}`, now + userMs);
    }

    return { allowed: true };
  }

  clear() {
    this.expirations.clear();
  }
}
