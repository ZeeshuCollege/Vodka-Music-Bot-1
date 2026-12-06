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

    const audio = snapshot.audio ?? {};
    const activePlayers =
      context.audioAdapter?.manager?.players?.size ?? Number(audio.activePlayers ?? 0);
    const playingPlayers = Number(audio.playingPlayers ?? 0);

    const dbStatus = context.getDatabaseStatus?.() ?? null;
    const dbText = dbStatus
      ? dbStatus.connected
        ? `Connected (${dbStatus.appliedMigrations ?? 0} migrations)`
        : 'Disconnected'
      : 'Unknown';

    const audioSummary = [
      `Mode: \`${audio.mode ?? 'single-server'}\``,
      `Engine: \`${audio.engine ?? '@discordjs/voice + ffmpeg-static'}\``,
      `Status: \`${audio.ready ? 'ready' : 'unavailable'}\` • FFmpeg: \`${audio.ffmpegAvailable !== false ? 'ok' : 'missing'}\``,
    ].join('\n');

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
          name: 'Audio Engine',
          value: audioSummary,
          inline: false,
        },
      )
      .setFooter({ text: `Node.js ${process.version}` })
      .setTimestamp();

    await context.reply({ embeds: [embed] });
  },
};
