import { EmbedBuilder } from 'discord.js';
import { DEFAULTS } from '../../../config/defaults.js';
import { DISABLED_SOURCE_REASONS, SOURCE_CAPABILITIES } from '../../audio/sourceResolver.js';

export default {
  name: 'sources',
  aliases: ['providers'],
  category: 'general',
  description: 'List enabled music sources, capabilities, and unsupported/disabled providers.',
  usage: 'sources',

  async execute(_message, _args, context) {
    const enabledLines = Object.values(SOURCE_CAPABILITIES).map((cap) => {
      const mode = cap.directPlayback
        ? 'Direct playback'
        : cap.mirrorPlayback
          ? 'Metadata / Mirror match (streams via playable source)'
          : 'Metadata only';
      const searchNote = cap.search ? `Search: \`${cap.aliases[0]}:<query>\`` : 'Links only';
      return `• **${cap.label}** — ${mode} (${searchNote})`;
    });

    const disabledLines = DISABLED_SOURCE_REASONS.map(
      (entry) => `• **${entry.name}** — ${entry.reason}`,
    );

    const embed = new EmbedBuilder()
      .setColor(DEFAULTS.EMBED_COLOR)
      .setTitle(`${DEFAULTS.BOT_NAME} — Music Sources`)
      .addFields(
        { name: 'Enabled Sources', value: enabledLines.join('\n') },
        { name: 'Disabled / Unverified Sources', value: disabledLines.join('\n') },
      )
      .setFooter({ text: 'See docs/music-sources.md for compatibility and policy notes.' });

    await context.reply({ embeds: [embed] });
  },
};
