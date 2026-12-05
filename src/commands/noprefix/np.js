import { EmbedBuilder } from 'discord.js';
import { DEFAULTS } from '../../../config/defaults.js';
import { requireBotOwner } from '../../permissions/requireDj.js';
import { AppError } from '../../utils/errors.js';

function parseUserMentionOrId(raw) {
  const value = String(raw ?? '').trim();
  const mentionMatch = value.match(/^<@!?(\d{17,20})>$/);
  if (mentionMatch) {
    return { id: mentionMatch[1], isExplicitUserMention: true };
  }
  if (/^\d{17,20}$/.test(value)) {
    return { id: value, isExplicitUserMention: false };
  }
  return { id: null, isExplicitUserMention: false };
}

function buildInfoEmbed(message, noPrefixService, botOwnerId, prefix) {
  const userId = message.author?.id;
  const guildId = message.guildId;

  const isOwner = Boolean(botOwnerId && userId === botOwnerId);
  const hasUserNp = Boolean(userId && noPrefixService?.hasUserExact(userId));
  const hasGuildNp = Boolean(guildId && noPrefixService?.hasGuildExact(guildId));

  const statusParts = [];
  if (isOwner) statusParts.push('Bot Owner (Permanent Global No Prefix)');
  if (hasUserNp) statusParts.push('User No Prefix Active');
  if (hasGuildNp) statusParts.push('Server No Prefix Active');
  if (statusParts.length === 0) statusParts.push(`Not Active (use prefix \`${prefix}\`)`);

  return new EmbedBuilder()
    .setColor(DEFAULTS.EMBED_COLOR)
    .setTitle(`${DEFAULTS.BOT_NAME} — No Prefix`)
    .setDescription(
      [
        'Use bot commands without typing a prefix.',
        '',
        '**Plans**',
        'Users - 69/month',
        'Guilds - 149/month',
        '',
        '**Commands (Bot Owner)**',
        `\`${prefix}np add <user>\` — Grant user No Prefix everywhere`,
        `\`${prefix}np add <guild id> <guild name>\` — Grant guild No Prefix for all members in that server`,
        `\`${prefix}np remove|rem <user | guild id>\` — Remove No Prefix from a user or guild`,
        `\`${prefix}np ulist\` — List all No Prefix users`,
        `\`${prefix}np glist\` — List all No Prefix guilds`,
      ].join('\n'),
    )
    .addFields({ name: 'Your Current Status', value: statusParts.join(' • '), inline: false })
    .setFooter({ text: 'Bot Owner has permanent No Prefix across every server.' });
}

export default {
  name: 'np',
  aliases: ['noprefix'],
  category: 'noprefix',
  description: 'View No Prefix pricing/info or manage No Prefix users and guilds (Bot Owner only).',
  usage:
    'np [add <@user|userId> | add <guildId> <guildName> | remove|rem <@user|userId|guildId> | ulist | glist]',
  cooldown: { userMs: 1500, guildMs: 400 },

  /**
   * @param {import('discord.js').Message} message
   * @param {string[]} args
   * @param {{
   *   env: Readonly<Record<string, unknown>>,
   *   noPrefixService?: import('../../services/noPrefixService.js').NoPrefixService,
   *   reply: Function
   * }} context
   */
  async execute(message, args, context) {
    const prefix = String(context.env?.BOT_PREFIX ?? DEFAULTS.BOT_PREFIX);
    const botOwnerId = String(context.env?.BOT_OWNER_ID ?? '').trim();
    const subcommand = args[0]?.toLowerCase() ?? '';

    if (!subcommand || subcommand === 'info' || subcommand === 'help') {
      await context.reply({
        embeds: [buildInfoEmbed(message, context.noPrefixService, botOwnerId, prefix)],
      });
      return;
    }

    requireBotOwner(message, botOwnerId);

    if (!context.noPrefixService) {
      throw new AppError('No Prefix service is not initialized.', { code: 'NOPREFIX_UNAVAILABLE' });
    }

    if (subcommand === 'add') {
      const targetArg = args[1];
      if (!targetArg) {
        throw new AppError(
          `Usage: \`${prefix}np add <user>\` or \`${prefix}np add <guild id> <guild name>\`.`,
          { code: 'INVALID_ARGS' },
        );
      }

      const parsedTarget = parseUserMentionOrId(targetArg);
      if (!parsedTarget.id) {
        throw new AppError('Provide a valid `@user` mention, user ID, or guild ID.', {
          code: 'INVALID_SNOWFLAKE',
        });
      }

      // User form: np add <@user> OR np add <userId> (no trailing guild name)
      if (parsedTarget.isExplicitUserMention || args.length === 2) {
        const result = context.noPrefixService.addUser(parsedTarget.id, message.author.id);
        await context.reply({
          content: result.added
            ? `Added **No Prefix** access for <@${parsedTarget.id}> (\`${parsedTarget.id}\`).`
            : `<@${parsedTarget.id}> (\`${parsedTarget.id}\`) already has **No Prefix** access.`,
          allowedMentions: { parse: [] },
        });
        return;
      }

      // Guild form: np add <guild id> <guild name>
      const guildName = args.slice(2).join(' ').trim();
      const result = context.noPrefixService.addGuild(
        parsedTarget.id,
        guildName,
        message.author.id,
      );
      await context.reply({
        content: result.added
          ? `Added **No Prefix** access for guild **${result.guildName}** (\`${result.guildId}\`).`
          : result.updatedName
            ? `Guild \`${result.guildId}\` already had No Prefix; updated name to **${result.guildName}**.`
            : `Guild **${result.guildName}** (\`${result.guildId}\`) already has **No Prefix** access.`,
        allowedMentions: { parse: [] },
      });
      return;
    }

    if (subcommand === 'remove' || subcommand === 'rem') {
      // Optional explicit keyword support: np rem user <id> / np rem guild <id>
      const hint = args[1]?.toLowerCase();
      if ((hint === 'user' || hint === 'guild') && args[2]) {
        const parsed = parseUserMentionOrId(args[2]);
        if (!parsed.id) {
          throw new AppError('Provide a valid user mention, user ID, or guild ID.', {
            code: 'INVALID_SNOWFLAKE',
          });
        }
        if (hint === 'user') {
          const res = context.noPrefixService.removeUser(parsed.id);
          await context.reply({
            content: res.removed
              ? `Removed **No Prefix** access from user <@${res.userId}> (\`${res.userId}\`).`
              : `User <@${res.userId}> (\`${res.userId}\`) does not have No Prefix access.`,
            allowedMentions: { parse: [] },
          });
          return;
        }
        const res = context.noPrefixService.removeGuild(parsed.id);
        await context.reply({
          content: res.removed
            ? `Removed **No Prefix** access from guild **${res.guildName ?? res.guildId}** (\`${res.guildId}\`).`
            : `Guild \`${res.guildId}\` does not have No Prefix access.`,
        });
        return;
      }

      const rawTarget = args[1];
      if (!rawTarget) {
        throw new AppError(`Usage: \`${prefix}np remove <user | guild id>\`.`, {
          code: 'INVALID_ARGS',
        });
      }

      const parsedTarget = parseUserMentionOrId(rawTarget);
      if (!parsedTarget.id) {
        throw new AppError('Provide a valid `@user` mention, user ID, or guild ID.', {
          code: 'INVALID_SNOWFLAKE',
        });
      }

      if (parsedTarget.isExplicitUserMention) {
        const res = context.noPrefixService.removeUser(parsedTarget.id);
        await context.reply({
          content: res.removed
            ? `Removed **No Prefix** access from <@${res.userId}> (\`${res.userId}\`).`
            : `<@${res.userId}> (\`${res.userId}\`) does not have No Prefix access.`,
          allowedMentions: { parse: [] },
        });
        return;
      }

      const hasUser = context.noPrefixService.hasUserExact(parsedTarget.id);
      const hasGuild = context.noPrefixService.hasGuildExact(parsedTarget.id);

      if (!hasUser && !hasGuild) {
        await context.reply({
          content: `No user or guild with ID \`${parsedTarget.id}\` currently has No Prefix access.`,
        });
        return;
      }

      const messages = [];
      if (hasUser) {
        const res = context.noPrefixService.removeUser(parsedTarget.id);
        if (res.removed) {
          messages.push(`user <@${res.userId}> (\`${res.userId}\`)`);
        }
      }
      if (hasGuild) {
        const res = context.noPrefixService.removeGuild(parsedTarget.id);
        if (res.removed) {
          messages.push(`guild **${res.guildName ?? res.guildId}** (\`${res.guildId}\`)`);
        }
      }

      await context.reply({
        content: `Removed **No Prefix** access from ${messages.join(' and ')}.`,
        allowedMentions: { parse: [] },
      });
      return;
    }

    if (subcommand === 'ulist') {
      const users = context.noPrefixService.listUsers();
      const lines =
        users.length > 0
          ? users.map((u, idx) => `${idx + 1}. <@${u.userId}> (\`${u.userId}\`)`)
          : ['*No individual users currently have No Prefix.*'];

      const maxLines = 40;
      const shown = lines.slice(0, maxLines);
      if (lines.length > maxLines) {
        shown.push(`*...and ${lines.length - maxLines} more user(s).*`);
      }

      await context.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(DEFAULTS.EMBED_COLOR)
            .setTitle(`${DEFAULTS.BOT_NAME} — No Prefix Users (${users.length})`)
            .setDescription(shown.join('\n'))
            .setFooter({
              text: botOwnerId
                ? `Plus Bot Owner (${botOwnerId}) permanently in all servers`
                : 'Bot Owner always has permanent No Prefix',
            }),
        ],
        allowedMentions: { parse: [] },
      });
      return;
    }

    if (subcommand === 'glist') {
      const guilds = context.noPrefixService.listGuilds();
      const lines =
        guilds.length > 0
          ? guilds.map((g, idx) => `${idx + 1}. **${g.guildName}** (\`${g.guildId}\`)`)
          : ['*No guilds currently have No Prefix.*'];

      const maxLines = 40;
      const shown = lines.slice(0, maxLines);
      if (lines.length > maxLines) {
        shown.push(`*...and ${lines.length - maxLines} more guild(s).*`);
      }

      await context.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(DEFAULTS.EMBED_COLOR)
            .setTitle(`${DEFAULTS.BOT_NAME} — No Prefix Guilds (${guilds.length})`)
            .setDescription(shown.join('\n'))
            .setFooter({ text: `Total No Prefix guilds: ${guilds.length}` }),
        ],
        allowedMentions: { parse: [] },
      });
      return;
    }

    throw new AppError(
      `Unknown No Prefix subcommand \`${subcommand}\`. Run \`${prefix}np\` for usage.`,
      { code: 'INVALID_SUBCOMMAND' },
    );
  },
};
