export const migration002NoPrefix = {
  id: '002_no_prefix',
  /**
   * @param {import('../connection.js').SqliteConnection} conn
   */
  up(conn) {
    conn.exec(`
      DROP TABLE IF EXISTS playback_history;

      CREATE TABLE IF NOT EXISTS no_prefix_users (
        user_id TEXT PRIMARY KEY,
        added_by TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS no_prefix_guilds (
        guild_id TEXT PRIMARY KEY,
        guild_name TEXT NOT NULL,
        added_by TEXT,
        created_at TEXT NOT NULL
      );
    `);
  },
};
