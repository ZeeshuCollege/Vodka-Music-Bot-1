/**
 * Repository for user favourites and saved track bookmarks backed by SQLite.
 */
export class PersonalRepository {
  /**
   * @param {import('../connection.js').SqliteConnection} conn
   */
  constructor(conn) {
    this.conn = conn;
  }

  /**
   * Builds a stable track identity string without storing signed stream URLs.
   * @param {{ identifier?: string, uri?: string | null, title?: string, sourceName?: string }} track
   * @returns {string}
   */
  static getTrackIdentity(track) {
    const source = String(track.sourceName || 'unknown').toLowerCase();
    const id = track.identifier || track.uri || track.title || 'unknown';
    return `${source}:${id}`;
  }

  /**
   * Toggles a track in user_favourites. Returns { favourited: boolean }.
   */
  toggleFavourite(userId, track) {
    const trackId = PersonalRepository.getTrackIdentity(track);
    const existing = this.conn
      .prepare('SELECT 1 FROM user_favourites WHERE user_id = ? AND track_id = ?')
      .get(userId, trackId);

    if (existing) {
      this.conn
        .prepare('DELETE FROM user_favourites WHERE user_id = ? AND track_id = ?')
        .run(userId, trackId);
      return { favourited: false };
    }

    this.conn
      .prepare(
        `INSERT INTO user_favourites (user_id, track_id, title, author, uri, source_name, duration_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        userId,
        trackId,
        String(track.title || 'Unknown'),
        String(track.author || 'Unknown Artist'),
        track.uri ?? null,
        String(track.sourceName || 'youtube'),
        Number(track.duration ?? 0),
        new Date().toISOString(),
      );

    return { favourited: true };
  }

  /**
   * Removes a favourite by track_id for a user.
   */
  removeFavourite(userId, trackId) {
    const res = this.conn
      .prepare('DELETE FROM user_favourites WHERE user_id = ? AND track_id = ?')
      .run(userId, trackId);
    return Number(res.changes ?? 0) > 0;
  }

  /**
   * Saves a track bookmark into user_saved_tracks (idempotent).
   */
  saveTrack(userId, track) {
    const trackId = PersonalRepository.getTrackIdentity(track);
    const existing = this.conn
      .prepare('SELECT 1 FROM user_saved_tracks WHERE user_id = ? AND track_id = ?')
      .get(userId, trackId);

    if (existing) {
      return { alreadySaved: true };
    }

    this.conn
      .prepare(
        `INSERT INTO user_saved_tracks (user_id, track_id, title, author, uri, source_name, duration_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        userId,
        trackId,
        String(track.title || 'Unknown'),
        String(track.author || 'Unknown Artist'),
        track.uri ?? null,
        String(track.sourceName || 'youtube'),
        Number(track.duration ?? 0),
        new Date().toISOString(),
      );

    return { alreadySaved: false };
  }

  listFavourites(userId, limit = 50) {
    return this.conn
      .prepare('SELECT * FROM user_favourites WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(userId, limit);
  }

  listSaved(userId, limit = 50) {
    return this.conn
      .prepare('SELECT * FROM user_saved_tracks WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(userId, limit);
  }
}
