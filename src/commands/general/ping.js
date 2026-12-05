import { EmbedBuilder } from 'discord.js';
import { DEFAULTS } from '../../../config/defaults.js';

export default {
  name: 'ping',
  aliases: ['latency'],
  category: 'general',
  description: 'Check bot latency and Discord Gateway heartbeat.',
  usage: 'ping',

  /**
   * @param {import('discord.js').Message} message
   * @param {string[]} _args
   * @param {{ env: Readonly<Record<string, unknown>>, reply: Function }} context
   */
  async execute(message, _args, context) {
    const start = Date.now();
    const sent = await context.reply({ content: 'Checking latency...' });
    const roundTripMs = Date.now() - start;
    const wsPing = Number.isFinite(message.client.ws.ping)
      ? `${Math.round(message.client.ws.ping)} ms`
      : 'Measuring...';

    const embed = new EmbedBuilder()
      .setColor(DEFAULTS.EMBED_COLOR)
      .setTitle(`${DEFAULTS.BOT_NAME} — Pong`)
      .addFields(
        { name: 'Message Latency', value: `${roundTripMs} ms`, inline: true },
        { name: 'Gateway Ping', value: wsPing, inline: true },
        { name: 'Prefix', value: `\`${context.env.BOT_PREFIX}\``, inline: true },
      )
      .setTimestamp();

    if (sent && typeof sent.edit === 'function') {
      await sent.edit({ content: '', embeds: [embed] });
    } else {
      await context.reply({ embeds: [embed] });
    }
  },
};
