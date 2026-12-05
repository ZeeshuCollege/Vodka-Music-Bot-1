import { EmbedBuilder } from 'discord.js';
import { DEFAULTS } from '../../../config/defaults.js';
import { getHealthSnapshot } from '../../health/health.js';

export default {
  name: 'audio',
  aliases: ['node', 'nodestatus'],
  category: 'general',
  description: 'Show NodeLink audio node connection state and diagnostics.',
  usage: 'audio',

  /**
   * @param {import('discord.js').Message} message
   * @param {string[]} _args
   * @param {{
   *   env: Readonly<Record<string, unknown>>,
   *   audioAdapter?: import('../../audio/audioAdapter.js').AudioAdapter,
   *   startedAt?: number,
   *   reply: Function
   * }} context
   */
  async execute(message, _args, context) {
    const snapshot = getHealthSnapshot({
      client: message.client,
      audioAdapter: context.audioAdapter,
      startedAt: context.startedAt,
    });

    const audio = snapshot.audio;
    const nodes = audio.nodes ?? [];
    const primaryNode = nodes[0];
    const pingMs =
      context.audioAdapter && primaryNode?.connected
        ? await context.audioAdapter.pingNode(primaryNode.identifier)
        : null;

    const embed = new EmbedBuilder()
      .setColor(DEFAULTS.EMBED_COLOR)
      .setTitle(`${DEFAULTS.BOT_NAME} — Audio Diagnostics`)
      .addFields(
        {
          name: 'Audio Status',
          value: audio.ready ? 'Ready' : 'Unavailable / Connecting',
          inline: true,
        },
        {
          name: 'Ready Nodes',
          value: `${audio.readyCount} / ${audio.totalCount}`,
          inline: true,
        },
        {
          name: 'Bot Memory',
          value: `${snapshot.memoryRssMb} MB RSS`,
          inline: true,
        },
      )
      .setTimestamp();

    if (nodes.length === 0) {
      embed.setDescription('No audio nodes are currently configured.');
    } else {
      const nodeLines = nodes.map((node, index) => {
        const latencyLabel =
          index === 0 && pingMs !== null
            ? `${pingMs} ms`
            : node.latencyMs !== null
              ? `${node.latencyMs} ms`
              : 'N/A';
        const protocol = node.secure ? 'wss' : 'ws';
        const parts = [
          `**${node.identifier}** (${protocol}://${node.host}:${node.port})`,
          `State: \`${node.state}\` • Connected: \`${node.connected ? 'yes' : 'no'}\``,
          `Ping: \`${latencyLabel}\` • NodeLink: \`${node.isNodeLink ? 'yes' : 'unknown'}\``,
        ];
        if (node.stats) {
          parts.push(
            `Players: \`${node.stats.playingPlayers}/${node.stats.players}\` • CPU: \`${node.stats.cpuSystemLoadPct ?? 'N/A'}%\` • Mem: \`${node.stats.memoryUsedMb ?? 'N/A'} MB\``,
          );
        }
        return parts.join('\n');
      });
      embed.setDescription(nodeLines.join('\n\n'));
    }

    await context.reply({ embeds: [embed] });
  },
};
