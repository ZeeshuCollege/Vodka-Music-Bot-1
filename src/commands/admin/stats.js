import { EmbedBuilder } from 'discord.js';
import { DEFAULTS } from '../../../config/defaults.js';
import { getHealthSnapshot } from '../../health/health.js';
import { requireBotOwner } from '../../permissions/requireDj.js';

function formatUptime(totalSeconds) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const days = Math.floor(sec / 86_400);
  const hours = Math.floor((sec % 86_400) / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const seconds = sec % 60;

  const parts = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0 || parts.length > 0) parts.push(`${hours}h`);
  if (minutes > 0 || parts.length > 0) parts.push(`${minutes}m`);
  parts.push(`${seconds}s`);
  return parts.join(' ');
}

export default {
  name: 'stats',
  aliases: ['botstats', 'diagnostics'],
  category: 'admin',
  description: 'Show operational bot diagnostics (Bot Owner only).',
  usage: 'stats',
  cooldown: { userMs: 3000, guildMs: 1000 },

  /**
   * @param {import('discord.js').Message} message
   * @param {string[]} _args
   * @param {{
   *   env: Readonly<Record<string, unknown>>,
   *   audioAdapter?: import('../../audio/audioAdapter.js').AudioAdapter,
   *   getDatabaseStatus?: () => { connected: boolean, appliedMigrations?: number },
   *   startedAt?: number,
   *   reply: Function
   * }} context
   */
  async execute(message, _args, context) {
    requireBotOwner(message, String(context.env?.BOT_OWNER_ID ?? ''));

    const snapshot = getHealthSnapshot({
      client: message.client,
      audioAdapter: context.audioAdapter,
      startedAt: context.startedAt,
    });

    const nodes = snapshot.audio.nodes ?? [];
    const activePlayers = context.audioAdapter?.manager?.players?.size ?? 0;
    const playingPlayers = nodes.reduce(
      (sum, node) => sum + Number(node.stats?.playingPlayers ?? 0),
      0,
    );

    const dbStatus = context.getDatabaseStatus?.() ?? null;
    const dbText = dbStatus
      ? dbStatus.connected
        ? `Connected (${dbStatus.appliedMigrations ?? 0} migrations)`
        : 'Disconnected'
      : 'Unknown';

    const nodeSummary =
      nodes.length === 0
        ? 'No nodes configured'
        : nodes
            .map((node) => {
              const mem = node.stats?.memoryUsedMb !== null && node.stats?.memoryUsedMb !== undefined
                ? `${node.stats.memoryUsedMb} MB`
                : 'N/A';
              const cpu = node.stats?.cpuSystemLoadPct !== null && node.stats?.cpuSystemLoadPct !== undefined
                ? `${node.stats.cpuSystemLoadPct}%`
                : 'N/A';
              return `**${node.identifier}**: \`${node.state}\` (${node.connected ? 'connected' : 'disconnected'}) • CPU \`${cpu}\` • Mem \`${mem}\``;
            })
            .join('\n');

    const embed = new EmbedBuilder()
      .setColor(DEFAULTS.EMBED_COLOR)
      .setTitle(`${DEFAULTS.BOT_NAME} — Owner Diagnostics`)
      .addFields(
        { name: 'Uptime', value: formatUptime(snapshot.uptimeSeconds), inline: true },
        { name: 'Servers', value: String(snapshot.discord.guildCount), inline: true },
        {
          name: 'WS Ping',
          value: snapshot.discord.wsPingMs !== null ? `${snapshot.discord.wsPingMs} ms` : 'N/A',
          inline: true,
        },
        {
          name: 'Active Players',
          value: `${activePlayers} guild (${playingPlayers} playing)`,
          inline: true,
        },
        {
          name: 'Memory (RSS / Heap)',
          value: `${snapshot.memoryRssMb} MB / ${snapshot.heapUsedMb} MB`,
          inline: true,
        },
        { name: 'SQLite Database', value: dbText, inline: true },
        {
          name: `Audio Nodes (${snapshot.audio.readyCount}/${snapshot.audio.totalCount} ready)`,
          value: nodeSummary,
          inline: false,
        },
      )
      .setFooter({ text: `Node.js ${process.version}` })
      .setTimestamp();

    await context.reply({ embeds: [embed] });
  },
};
