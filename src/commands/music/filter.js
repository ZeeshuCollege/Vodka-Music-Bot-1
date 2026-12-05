import { EmbedBuilder } from 'discord.js';
import { DEFAULTS } from '../../../config/defaults.js';
import { FILTER_PRESETS } from '../../ui/components/nowPlayingView.js';
import { AppError } from '../../utils/errors.js';

export default {
  name: 'filter',
  aliases: ['filters', 'fx'],
  category: 'music',
  description: 'Apply an audio filter preset or reset filters (use `,filter reset`).',
  usage: 'filter [preset|reset]',

  async execute(message, args, context) {
    if (!context.playbackService || !context.audioAdapter) {
      throw new AppError('Audio playback service is not initialized.', { code: 'AUDIO_UNAVAILABLE' });
    }

    if (!args[0]) {
      const player = context.audioAdapter.getPlayer(message.guildId);
      const active = player?.filters?.enabled?.[0] ?? 'None';
      const list = FILTER_PRESETS.map((p) => `\`${p.id}\` — ${p.description}`).join('\n');

      const embed = new EmbedBuilder()
        .setColor(DEFAULTS.EMBED_COLOR)
        .setTitle(`${DEFAULTS.BOT_NAME} — Audio Filters`)
        .setDescription(list)
        .addFields({ name: 'Active Filter', value: `\`${active}\`` })
        .setFooter({ text: `Example: ${context.env?.BOT_PREFIX ?? ','}filter nightcore` });

      await context.reply({ embeds: [embed] });
      return;
    }

    const applied = await context.playbackService.setFilter(message, args[0]);
    await context.reply(
      applied.id === 'reset'
        ? 'Audio filters **reset**.'
        : `Applied filter **${applied.label}** (\`${applied.id}\`).`,
    );
  },
};
