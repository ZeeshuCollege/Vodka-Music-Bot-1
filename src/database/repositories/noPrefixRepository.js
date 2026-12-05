/**
 * Persists No Prefix authorized users and guilds in SQLite.
 */
export class NoPrefixRepository {
  /**
   * @param {import('../connection.js').SqliteConnection} conn
   */
  constructor(conn) {
    this.conn = conn;
  }

  hasUser(userId) {
    const row = this.conn
      .prepare('SELECT 1 AS ok FROM no_prefix_users WHERE user_id = ?')
      .get(userId);
    return Boolean(row);
  }

  addUser(userId, addedBy = null) {
    const existing = this.hasUser(userId);
    if (existing) {
      return { added: false, userId };
    }
    const now = new Date().toISOString();
    this.conn
      .prepare('INSERT INTO no_prefix_users (user_id, added_by, created_at) VALUES (?, ?, ?)')
      .run(userId, addedBy, now);
    return { added: true, userId, addedBy, createdAt: now };
  }

  removeUser(userId) {
    const result = this.conn
      .prepare('DELETE FROM no_prefix_users WHERE user_id = ?')
      .run(userId);
    return result.changes > 0;
  }

  listUsers() {
    const rows = this.conn
      .prepare(
        `
        SELECT user_id, added_by, created_at
        FROM no_prefix_users
        ORDER BY created_at ASC, user_id ASC
        `,
      )
      .all();
    return rows.map((r) => ({
      userId: r.user_id,
      addedBy: r.added_by ?? null,
      createdAt: r.created_at,
    }));
  }

  hasGuild(guildId) {
    const row = this.conn
      .prepare('SELECT 1 AS ok FROM no_prefix_guilds WHERE guild_id = ?')
      .get(guildId);
    return Boolean(row);
  }

  addGuild(guildId, guildName, addedBy = null) {
    const existing = this.conn
      .prepare('SELECT guild_id, guild_name, added_by, created_at FROM no_prefix_guilds WHERE guild_id = ?')
      .get(guildId);

    if (existing) {
      if (existing.guild_name !== guildName) {
        this.conn
          .prepare('UPDATE no_prefix_guilds SET guild_name = ? WHERE guild_id = ?')
          .run(guildName, guildId);
        return {
          added: false,
          updatedName: true,
          guildId,
          guildName,
          addedBy: existing.added_by ?? null,
          createdAt: existing.created_at,
        };
      }
      return {
        added: false,
        updatedName: false,
        guildId,
        guildName: existing.guild_name,
        addedBy: existing.added_by ?? null,
        createdAt: existing.created_at,
      };
    }

    const now = new Date().toISOString();
    this.conn
      .prepare(
        'INSERT INTO no_prefix_guilds (guild_id, guild_name, added_by, created_at) VALUES (?, ?, ?, ?)',
      )
      .run(guildId, guildName, addedBy, now);

    return {
      added: true,
      updatedName: false,
      guildId,
      guildName,
      addedBy,
      createdAt: now,
    };
  }

  removeGuild(guildId) {
    const result = this.conn
      .prepare('DELETE FROM no_prefix_guilds WHERE guild_id = ?')
      .run(guildId);
    return result.changes > 0;
  }

  listGuilds() {
    const rows = this.conn
      .prepare(
        `
        SELECT guild_id, guild_name, added_by, created_at
        FROM no_prefix_guilds
        ORDER BY created_at ASC, guild_id ASC
        `,
      )
      .all();
    return rows.map((r) => ({
      guildId: r.guild_id,
      guildName: r.guild_name,
      addedBy: r.added_by ?? null,
      createdAt: r.created_at,
    }));
  }
}
