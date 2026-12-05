/**
 * Repository for user-owned playlists and ordered playlist tracks.
 */
export class PlaylistRepository {
  /**
   * @param {import('../connection.js').SqliteConnection} conn
   */
  constructor(conn) {
    this.conn = conn;
  }

  countByOwner(ownerUserId) {
    const row = this.conn
      .prepare('SELECT COUNT(*) AS count FROM playlists WHERE owner_user_id = ?')
      .get(ownerUserId);
    return Number(row?.count ?? 0);
  }

  listByOwner(ownerUserId) {
    return this.conn
      .prepare(
        `SELECT p.*, COUNT(pt.id) AS track_count
         FROM playlists p
         LEFT JOIN playlist_tracks pt ON pt.playlist_id = p.id
         WHERE p.owner_user_id = ?
         GROUP BY p.id
         ORDER BY p.updated_at DESC, p.id DESC`,
      )
      .all(ownerUserId);
  }

  getByName(ownerUserId, name) {
    return (
      this.conn
        .prepare('SELECT * FROM playlists WHERE owner_user_id = ? AND name = ? COLLATE NOCASE')
        .get(ownerUserId, name) ?? null
    );
  }

  getById(id) {
    return this.conn.prepare('SELECT * FROM playlists WHERE id = ?').get(id) ?? null;
  }

  createPlaylist({ ownerUserId, guildId = null, name, visibility = 'private' }) {
    const now = new Date().toISOString();
    const res = this.conn
      .prepare(
        `INSERT INTO playlists (owner_user_id, guild_id, name, visibility, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(ownerUserId, guildId, name, visibility, now, now);

    return this.getById(Number(res.lastInsertRowid));
  }

  renamePlaylist(playlistId, newName) {
    const now = new Date().toISOString();
    this.conn
      .prepare('UPDATE playlists SET name = ?, updated_at = ? WHERE id = ?')
      .run(newName, now, playlistId);
    return this.getById(playlistId);
  }

  deletePlaylist(playlistId) {
    const res = this.conn.prepare('DELETE FROM playlists WHERE id = ?').run(playlistId);
    return Number(res.changes ?? 0) > 0;
  }

  getTracks(playlistId) {
    return this.conn
      .prepare('SELECT * FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC')
      .all(playlistId);
  }

  addTrack(playlistId, track) {
    return this.conn.transaction(() => {
      const row = this.conn
        .prepare('SELECT COALESCE(MAX(position), 0) AS max_pos FROM playlist_tracks WHERE playlist_id = ?')
        .get(playlistId);
      const nextPosition = Number(row?.max_pos ?? 0) + 1;
      const now = new Date().toISOString();

      this.conn
        .prepare(
          `INSERT INTO playlist_tracks (
             playlist_id, position, title, author, source_name,
             source_uri, identifier, duration_ms, artwork_url, is_stream, metadata_json, added_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          playlistId,
          nextPosition,
          String(track.title || 'Unknown'),
          String(track.author || 'Unknown Artist'),
          String(track.sourceName || 'youtube'),
          track.uri ?? null,
          track.identifier ?? null,
          Number(track.duration ?? 0),
          track.artworkUrl ?? track.thumbnail ?? null,
          track.isStream ? 1 : 0,
          JSON.stringify({}),
          now,
        );

      this.conn.prepare('UPDATE playlists SET updated_at = ? WHERE id = ?').run(now, playlistId);
      return nextPosition;
    });
  }

  removeTrackAtPosition(playlistId, position) {
    return this.conn.transaction(() => {
      const target = this.conn
        .prepare('SELECT * FROM playlist_tracks WHERE playlist_id = ? AND position = ?')
        .get(playlistId, position);
      if (!target) return null;

      this.conn
        .prepare('DELETE FROM playlist_tracks WHERE id = ?')
        .run(target.id);

      this.conn
        .prepare(
          'UPDATE playlist_tracks SET position = position - 1 WHERE playlist_id = ? AND position > ?',
        )
        .run(playlistId, position);

      this.conn
        .prepare('UPDATE playlists SET updated_at = ? WHERE id = ?')
        .run(new Date().toISOString(), playlistId);

      return target;
    });
  }
}
