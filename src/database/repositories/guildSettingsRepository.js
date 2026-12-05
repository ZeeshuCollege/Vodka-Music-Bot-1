import { DEFAULTS } from '../../../config/defaults.js';

/**
 * Repository for per-guild configuration and 24/7 persistence.
 */
export class GuildSettingsRepository {
  /**
   * @param {import('../connection.js').SqliteConnection} conn
   */
  constructor(conn) {
    this.conn = conn;
  }

  static parseRow(row) {
    if (!row) return null;
    let djRoleIds = [];
    let featureToggles = {};
    try {
      djRoleIds = JSON.parse(row.dj_roles_json || '[]');
    } catch {
      djRoleIds = [];
    }
    try {
      featureToggles = JSON.parse(row.feature_toggles_json || '{}');
    } catch {
      featureToggles = {};
    }

    return {
      guildId: row.guild_id,
      djRoleIds: Array.isArray(djRoleIds) ? djRoleIds : [],
      defaultVolume: Number(row.default_volume ?? DEFAULTS.DEFAULT_VOLUME),
      maxQueueSize: Number(row.max_queue_size ?? DEFAULTS.MAX_QUEUE_SIZE),
      idleDisconnectMinutes: Number(
        row.idle_disconnect_minutes ?? DEFAULTS.IDLE_DISCONNECT_MINUTES,
      ),
      requestChannelId: row.request_channel_id ?? null,
      autoplayDefault: Boolean(row.autoplay_default),
      twentyFourSeven: Boolean(row.twenty_four_seven),
      requesterCanControl: Boolean(row.requester_can_control),
      featureToggles,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  getByGuildId(guildId) {
    const row = this.conn
      .prepare('SELECT * FROM guild_settings WHERE guild_id = ?')
      .get(String(guildId));
    return GuildSettingsRepository.parseRow(row);
  }

  getOrDefault(guildId, defaults = {}) {
    const existing = this.getByGuildId(guildId);
    if (existing) return existing;

    return {
      guildId: String(guildId),
      djRoleIds: [],
      defaultVolume: defaults.defaultVolume ?? DEFAULTS.DEFAULT_VOLUME,
      maxQueueSize: defaults.maxQueueSize ?? DEFAULTS.MAX_QUEUE_SIZE,
      idleDisconnectMinutes: defaults.idleDisconnectMinutes ?? DEFAULTS.IDLE_DISCONNECT_MINUTES,
      requestChannelId: null,
      autoplayDefault: false,
      twentyFourSeven: false,
      requesterCanControl: true,
      featureToggles: {},
    };
  }

  upsert(guildId, patch) {
    const existing = this.getOrDefault(guildId);
    const merged = { ...existing, ...patch, guildId: String(guildId) };
    const now = new Date().toISOString();

    this.conn
      .prepare(
        `INSERT INTO guild_settings (
           guild_id, dj_roles_json, default_volume, max_queue_size, idle_disconnect_minutes,
           request_channel_id, autoplay_default, twenty_four_seven, requester_can_control,
           feature_toggles_json, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(guild_id) DO UPDATE SET
           dj_roles_json = excluded.dj_roles_json,
           default_volume = excluded.default_volume,
           max_queue_size = excluded.max_queue_size,
           idle_disconnect_minutes = excluded.idle_disconnect_minutes,
           request_channel_id = excluded.request_channel_id,
           autoplay_default = excluded.autoplay_default,
           twenty_four_seven = excluded.twenty_four_seven,
           requester_can_control = excluded.requester_can_control,
           feature_toggles_json = excluded.feature_toggles_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        merged.guildId,
        JSON.stringify(merged.djRoleIds ?? []),
        Number(merged.defaultVolume),
        Number(merged.maxQueueSize),
        Number(merged.idleDisconnectMinutes),
        merged.requestChannelId ?? null,
        merged.autoplayDefault ? 1 : 0,
        merged.twentyFourSeven ? 1 : 0,
        merged.requesterCanControl ? 1 : 0,
        JSON.stringify(merged.featureToggles ?? {}),
        existing.createdAt ?? now,
        now,
      );

    return this.getByGuildId(merged.guildId);
  }

  reset(guildId) {
    this.conn.prepare('DELETE FROM guild_settings WHERE guild_id = ?').run(String(guildId));
    return this.getOrDefault(guildId);
  }

  listTwentyFourSevenGuildIds() {
    const rows = this.conn
      .prepare('SELECT guild_id FROM guild_settings WHERE twenty_four_seven = 1')
      .all();
    return rows.map((r) => r.guild_id);
  }
}
