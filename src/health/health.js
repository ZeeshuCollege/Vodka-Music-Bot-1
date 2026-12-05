/**
 * Builds a safe operational health snapshot without exposing secrets.
 * @param {{
 *   client: import('discord.js').Client,
 *   audioAdapter?: { getStatusSnapshot: () => Record<string, unknown> },
 *   startedAt?: number
 * }} deps
 */
export function getHealthSnapshot({ client, audioAdapter, startedAt = Date.now() }) {
  const memory = process.memoryUsage();
  const audio = audioAdapter
    ? audioAdapter.getStatusSnapshot()
    : { ready: false, readyCount: 0, totalCount: 0, nodes: [] };

  return {
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    memoryRssMb: Number((memory.rss / (1024 * 1024)).toFixed(1)),
    heapUsedMb: Number((memory.heapUsed / (1024 * 1024)).toFixed(1)),
    discord: {
      ready: typeof client.isReady === 'function' ? client.isReady() : false,
      guildCount: client.guilds?.cache?.size ?? 0,
      wsPingMs: Number.isFinite(client.ws?.ping) ? Math.round(client.ws.ping) : null,
    },
    audio,
  };
}
