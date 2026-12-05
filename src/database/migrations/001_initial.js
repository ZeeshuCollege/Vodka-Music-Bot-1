export const migration001Initial = {
  id: '001_initial',
  /**
   * @param {import('../connection.js').SqliteConnection} conn
   */
  up(conn) {
    conn.exec(`
      CREATE TABLE IF NOT EXISTS guild_settings (
        guild_id TEXT PRIMARY KEY,
        dj_roles_json TEXT NOT NULL DEFAULT '[]',
        default_volume INTEGER NOT NULL DEFAULT 50,
        max_queue_size INTEGER NOT NULL DEFAULT 100,
        idle_disconnect_minutes INTEGER NOT NULL DEFAULT 5,
        request_channel_id TEXT,
        autoplay_default INTEGER NOT NULL DEFAULT 0,
        twenty_four_seven INTEGER NOT NULL DEFAULT 0,
        requester_can_control INTEGER NOT NULL DEFAULT 1,
        feature_toggles_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS playlists (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_user_id TEXT NOT NULL,
        guild_id TEXT,
        name TEXT NOT NULL,
        visibility TEXT NOT NULL DEFAULT 'private',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(owner_user_id, name COLLATE NOCASE)
      );
      CREATE INDEX IF NOT EXISTS idx_playlists_owner ON playlists(owner_user_id);

      CREATE TABLE IF NOT EXISTS playlist_tracks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        playlist_id INTEGER NOT NULL,
        position INTEGER NOT NULL,
        title TEXT NOT NULL,
        author TEXT NOT NULL,
        source_name TEXT NOT NULL,
        source_uri TEXT,
        identifier TEXT,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        artwork_url TEXT,
        is_stream INTEGER NOT NULL DEFAULT 0,
        metadata_json TEXT NOT NULL DEFAULT '{}',
        added_at TEXT NOT NULL,
        FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_playlist_tracks_playlist_pos
        ON playlist_tracks(playlist_id, position);

      CREATE TABLE IF NOT EXISTS user_favourites (
        user_id TEXT NOT NULL,
        track_id TEXT NOT NULL,
        title TEXT NOT NULL,
        author TEXT NOT NULL,
        uri TEXT,
        source_name TEXT NOT NULL,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        PRIMARY KEY (user_id, track_id)
      );
      CREATE INDEX IF NOT EXISTS idx_user_favourites_user_created
        ON user_favourites(user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS user_saved_tracks (
        user_id TEXT NOT NULL,
        track_id TEXT NOT NULL,
        title TEXT NOT NULL,
        author TEXT NOT NULL,
        uri TEXT,
        source_name TEXT NOT NULL,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        PRIMARY KEY (user_id, track_id)
      );
      CREATE INDEX IF NOT EXISTS idx_user_saved_user_created
        ON user_saved_tracks(user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS playback_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        requester_id TEXT,
        title TEXT NOT NULL,
        author TEXT NOT NULL,
        source_name TEXT NOT NULL,
        source_uri TEXT,
        identifier TEXT,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        played_at TEXT NOT NULL,
        outcome TEXT NOT NULL DEFAULT 'started'
      );
      CREATE INDEX IF NOT EXISTS idx_playback_history_guild_played
        ON playback_history(guild_id, played_at DESC);

      CREATE TABLE IF NOT EXISTS queue_snapshots (
        guild_id TEXT PRIMARY KEY,
        voice_channel_id TEXT NOT NULL,
        text_channel_id TEXT NOT NULL,
        volume INTEGER NOT NULL DEFAULT 50,
        loop_mode TEXT NOT NULL DEFAULT 'off',
        current_json TEXT,
        queue_json TEXT NOT NULL DEFAULT '[]',
        updated_at TEXT NOT NULL
      );
    `);
  },
};
