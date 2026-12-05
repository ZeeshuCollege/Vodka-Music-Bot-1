/**
 * Strips volatile or signed stream properties and persists only safe track metadata.
 * @param {import('moonlink.js').Track | Record<string, any> | null | undefined} track
 */
export function serializeSafeTrackMetadata(track) {
  if (!track) return null;
  return {
    title: String(track.title || 'Unknown'),
    author: String(track.author || 'Unknown Artist'),
    sourceName: String(track.sourceName || 'youtube'),
    uri: track.uri ?? null,
    identifier: track.identifier ?? null,
    duration: Number(track.duration ?? 0),
    isStream: Boolean(track.isStream),
    requester: track.requester?.id
      ? {
          id: String(track.requester.id),
          username: track.requester.username ?? null,
        }
      : null,
  };
}

/**
 * Repository for safe queue metadata snapshots used on process restart recovery.
 */
export class QueueSnapshotRepository {
  /**
   * @param {import('../connection.js').SqliteConnection} conn
   */
  constructor(conn) {
    this.conn = conn;
  }

  saveSnapshot({ guildId, voiceChannelId, textChannelId, volume, loopMode, current, queue }) {
    const safeCurrent = serializeSafeTrackMetadata(current);
    const safeQueue = (queue ?? []).map(serializeSafeTrackMetadata).filter(Boolean);
    const now = new Date().toISOString();

    this.conn
      .prepare(
        `INSERT INTO queue_snapshots (
           guild_id, voice_channel_id, text_channel_id, volume, loop_mode,
           current_json, queue_json, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(guild_id) DO UPDATE SET
           voice_channel_id = excluded.voice_channel_id,
           text_channel_id = excluded.text_channel_id,
           volume = excluded.volume,
           loop_mode = excluded.loop_mode,
           current_json = excluded.current_json,
           queue_json = excluded.queue_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        String(guildId),
        String(voiceChannelId),
        String(textChannelId),
        Number(volume ?? 50),
        String(loopMode ?? 'off'),
        safeCurrent ? JSON.stringify(safeCurrent) : null,
        JSON.stringify(safeQueue),
        now,
      );
  }

  static parseRow(row) {
    if (!row) return null;
    let current = null;
    let queue = [];
    try {
      current = row.current_json ? JSON.parse(row.current_json) : null;
    } catch {
      current = null;
    }
    try {
      queue = JSON.parse(row.queue_json || '[]');
    } catch {
      queue = [];
    }

    return {
      guildId: row.guild_id,
      voiceChannelId: row.voice_channel_id,
      textChannelId: row.text_channel_id,
      volume: Number(row.volume ?? 50),
      loopMode: row.loop_mode || 'off',
      current,
      queue: Array.isArray(queue) ? queue : [],
      updatedAt: row.updated_at,
    };
  }

  getSnapshot(guildId) {
    const row = this.conn
      .prepare('SELECT * FROM queue_snapshots WHERE guild_id = ?')
      .get(String(guildId));
    return QueueSnapshotRepository.parseRow(row);
  }

  listAllSnapshots() {
    const rows = this.conn.prepare('SELECT * FROM queue_snapshots').all();
    return rows.map(QueueSnapshotRepository.parseRow).filter(Boolean);
  }

  deleteSnapshot(guildId) {
    this.conn.prepare('DELETE FROM queue_snapshots WHERE guild_id = ?').run(String(guildId));
  }
}
