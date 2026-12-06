import { EmbedBuilder } from 'discord.js';
import { DEFAULTS } from '../../../config/defaults.js';
import { getHealthSnapshot } from '../../health/health.js';

export default {
  name: 'audio',
  aliases: ['node', 'nodestatus'],
  category: 'general',
  description: 'Show single-server in-process audio engine status and diagnostics.',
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
    const activePlayers = Number(audio.activePlayers ?? 0);
    const playingPlayers = Number(audio.playingPlayers ?? 0);

    const embed = new EmbedBuilder()
      .setColor(DEFAULTS.EMBED_COLOR)
      .setTitle(`${DEFAULTS.BOT_NAME} — Audio Diagnostics`)
      .setDescription(
        'Running in **single-server mode** (`@discordjs/voice` + `ffmpeg-static`, no external audio server required).',
      )
      .addFields(
        {
          name: 'Audio Status',
          value: audio.ready ? 'Ready' : 'Unavailable',
          inline: true,
        },
        {
          name: 'FFmpeg Binary',
          value: audio.ffmpegAvailable ? 'Available' : 'Missing',
          inline: true,
        },
        {
          name: 'Active Players',
          value: `${activePlayers} guild (${playingPlayers} playing)`,
          inline: true,
        },
        {
          name: 'Bot Memory',
          value: `${snapshot.memoryRssMb} MB RSS`,
          inline: true,
        },
        {
          name: 'Runtime',
          value: `Node.js ${process.version}`,
          inline: true,
        },
      )
      .setTimestamp();

    await context.reply({ embeds: [embed] });
  },
};
