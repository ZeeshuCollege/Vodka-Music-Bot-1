import { EmbedBuilder } from 'discord.js';
import { DEFAULTS } from '../../../config/defaults.js';

export default {
  name: 'help',
  aliases: ['h', 'commands'],
  category: 'general',
  description: 'List available commands or show details for a specific command.',
  usage: 'help [command]',

  /**
   * @param {import('discord.js').Message} message
   * @param {string[]} args
   * @param {{ env: Readonly<Record<string, unknown>>, reply: Function }} context
   */
  async execute(message, args, context) {
    const prefix = String(context.env.BOT_PREFIX ?? DEFAULTS.BOT_PREFIX);
    const commands = message.client.commands;

    const query = args[0]?.toLowerCase();
    if (query) {
      const resolvedName = message.client.aliases.get(query) ?? query;
      const command = commands.get(resolvedName);

      if (!command) {
        await context.reply({
          content: `Unknown command \`${query}\`. Run \`${prefix}help\` to see available commands.`,
        });
        return;
      }

      const detailEmbed = new EmbedBuilder()
        .setColor(DEFAULTS.EMBED_COLOR)
        .setTitle(`${DEFAULTS.BOT_NAME} — ${prefix}${command.name}`)
        .setDescription(command.description)
        .addFields(
          { name: 'Usage', value: `\`${prefix}${command.usage ?? command.name}\``, inline: true },
          {
            name: 'Aliases',
            value: command.aliases?.length
              ? command.aliases.map((a) => `\`${prefix}${a}\``).join(', ')
              : 'None',
            inline: true,
          },
          { name: 'Category', value: command.category ?? 'general', inline: true },
        );

      await context.reply({ embeds: [detailEmbed] });
      return;
    }

    const lines = [...commands.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((cmd) => `\`${prefix}${cmd.name}\` — ${cmd.description}`);

    const embed = new EmbedBuilder()
      .setColor(DEFAULTS.EMBED_COLOR)
      .setTitle(`${DEFAULTS.BOT_NAME} — Commands`)
      .setDescription(lines.length > 0 ? lines.join('\n') : 'No commands are currently loaded.')
      .setFooter({ text: `Use ${prefix}help <command> for details • Music playback arrives in Phase 2–3` });

    await context.reply({ embeds: [embed] });
  },
};
