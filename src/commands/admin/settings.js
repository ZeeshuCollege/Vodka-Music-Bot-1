import { EmbedBuilder } from 'discord.js';
import { DEFAULTS } from '../../../config/defaults.js';
import { requireManageGuild } from '../../permissions/requireManageGuild.js';
import { AppError } from '../../utils/errors.js';

function parseOnOff(raw, usage) {
  const normalized = String(raw ?? '').trim().toLowerCase();
  if (['on', 'true', 'enable', 'enabled', 'yes'].includes(normalized)) return true;
  if (['off', 'false', 'disable', 'disabled', 'no'].includes(normalized)) return false;
  throw new AppError(usage, { code: 'INVALID_TOGGLE' });
}

function extractRoleId(message, rawArg) {
  const raw = String(rawArg ?? '').trim();
  const mentionMatch = raw.match(/^<@&(\d{17,20})>$/);
  const roleId = mentionMatch ? mentionMatch[1] : /^\d{17,20}$/.test(raw) ? raw : null;
  if (!roleId) {
    throw new AppError('Mention a role or provide a valid role ID.', {
      code: 'INVALID_ROLE_ID',
    });
  }

  const roleCache = message.guild?.roles?.cache;
  if (roleCache && roleCache.size > 0 && !roleCache.has(roleId)) {
    throw new AppError('That role could not be found in this server.', {
      code: 'ROLE_NOT_FOUND',
    });
  }

  return roleId;
}

function extractChannelId(message, rawArg) {
  const raw = String(rawArg ?? '').trim();
  const mentionMatch = raw.match(/^<#(\d{17,20})>$/);
  const channelId = mentionMatch ? mentionMatch[1] : /^\d{17,20}$/.test(raw) ? raw : null;
  if (!channelId) {
    throw new AppError('Mention a text channel, provide a channel ID, or pass `clear`.', {
      code: 'INVALID_CHANNEL',
    });
  }

  const channelCache = message.guild?.channels?.cache;
  if (channelCache && channelCache.size > 0) {
    const channel = channelCache.get(channelId);
    if (!channel) {
      throw new AppError('That channel could not be found in this server.', {
        code: 'CHANNEL_NOT_FOUND',
      });
    }
    if (typeof channel.isTextBased === 'function' && !channel.isTextBased()) {
      throw new AppError('The request channel must be a text-based channel.', {
        code: 'INVALID_CHANNEL_TYPE',
      });
    }
  }

  return channelId;
}

function buildSettingsEmbed(settings, prefix, titleSuffix = 'Server Settings') {
  const djRolesText =
    settings.djRoleIds.length > 0
      ? settings.djRoleIds.map((id) => `<@&${id}>`).join(', ')
      : 'None (all voice channel members can control playback)';

  return new EmbedBuilder()
    .setColor(DEFAULTS.EMBED_COLOR)
    .setTitle(`${DEFAULTS.BOT_NAME} — ${titleSuffix}`)
    .addFields(
      { name: 'DJ Roles', value: djRolesText, inline: false },
      {
        name: 'DJ-Only Mode',
        value: settings.featureToggles?.djOnly ? 'On' : 'Off',
        inline: true,
      },
      {
        name: 'Requester Own-Track Control',
        value: settings.requesterCanControl ? 'On' : 'Off',
        inline: true,
      },
      { name: 'Default Volume', value: `${settings.defaultVolume}%`, inline: true },
      { name: 'Queue Limit', value: `${settings.maxQueueSize} tracks`, inline: true },
      {
        name: 'Idle Timeout',
        value: `${settings.idleDisconnectMinutes} minute(s)`,
        inline: true,
      },
      { name: 'Autoplay Default', value: settings.autoplayDefault ? 'On' : 'Off', inline: true },
      {
        name: 'Request Channel',
        value: settings.requestChannelId
          ? `<#${settings.requestChannelId}>`
          : 'Unrestricted (command channel)',
        inline: true,
      },
      { name: '24/7 Mode', value: settings.twentyFourSeven ? 'On' : 'Off', inline: true },
    )
    .setFooter({
      text: `Configure with ${prefix}settings <dj-role|default-volume|queue-limit|request-channel|idle-timeout|autoplay|permissions|reset>`,
    });
}

export default {
  name: 'settings',
  aliases: ['config', 'set'],
  category: 'admin',
  description: 'View or manage per-server bot settings (requires Manage Server).',
  usage:
    'settings [view | dj-role <add|remove|list> [@role] | default-volume <0-100> | queue-limit <1-1000> | request-channel <#channel|clear> | idle-timeout <1-1440> | autoplay <on|off> | permissions <requester-control|dj-only> <on|off> | reset]',
  cooldown: { userMs: 2000, guildMs: 500 },

  /**
   * @param {import('discord.js').Message} message
   * @param {string[]} args
   * @param {{
   *   env: Readonly<Record<string, unknown>>,
   *   settingsService?: import('../../services/settingsService.js').SettingsService,
   *   playerService?: import('../../services/playerService.js').PlayerService,
   *   reply: Function
   * }} context
   */
  async execute(message, args, context) {
    requireManageGuild(message, String(context.env?.BOT_OWNER_ID ?? ''));

    if (!context.settingsService) {
      throw new AppError('Settings service is not initialized.', { code: 'SETTINGS_UNAVAILABLE' });
    }

    const prefix = String(context.env?.BOT_PREFIX ?? DEFAULTS.BOT_PREFIX);
    const subcommand = args[0]?.toLowerCase() ?? 'view';

    if (subcommand === 'view' || subcommand === 'show' || subcommand === 'list') {
      const settings = context.settingsService.getSettings(message.guildId);
      await context.reply({ embeds: [buildSettingsEmbed(settings, prefix)] });
      return;
    }

    if (subcommand === 'dj-role' || subcommand === 'djrole' || subcommand === 'dj') {
      const action = args[1]?.toLowerCase() ?? 'list';
      if (action === 'list') {
        const settings = context.settingsService.getSettings(message.guildId);
        const listText =
          settings.djRoleIds.length > 0
            ? settings.djRoleIds.map((id, idx) => `${idx + 1}. <@&${id}> (\`${id}\`)`).join('\n')
            : `No DJ roles configured. Add one with \`${prefix}settings dj-role add @Role\`.`;
        await context.reply({
          embeds: [
            new EmbedBuilder()
              .setColor(DEFAULTS.EMBED_COLOR)
              .setTitle(`${DEFAULTS.BOT_NAME} — DJ Roles`)
              .setDescription(listText),
          ],
        });
        return;
      }

      if (action === 'add') {
        const roleId = extractRoleId(message, args[2]);
        const { added } = context.settingsService.addDjRole(message.guildId, roleId);
        await context.reply({
          content: added
            ? `Added <@&${roleId}> as a DJ role.`
            : `<@&${roleId}> is already configured as a DJ role.`,
          allowedMentions: { parse: [] },
        });
        return;
      }

      if (action === 'remove' || action === 'rm' || action === 'del') {
        const roleId = extractRoleId(message, args[2]);
        const { removed } = context.settingsService.removeDjRole(message.guildId, roleId);
        await context.reply({
          content: removed
            ? `Removed <@&${roleId}> from DJ roles.`
            : `<@&${roleId}> is not currently configured as a DJ role.`,
          allowedMentions: { parse: [] },
        });
        return;
      }

      throw new AppError(`Usage: \`${prefix}settings dj-role <add|remove|list> [@role|roleId]\`.`, {
        code: 'INVALID_SUBCOMMAND',
      });
    }

    if (subcommand === 'default-volume' || subcommand === 'volume' || subcommand === 'vol') {
      const updated = context.settingsService.setDefaultVolume(message.guildId, args[1]);
      await context.reply({
        content: `Default player volume set to **${updated.defaultVolume}%**.`,
      });
      return;
    }

    if (subcommand === 'queue-limit' || subcommand === 'queuelimit' || subcommand === 'maxqueue') {
      const updated = context.settingsService.setQueueLimit(message.guildId, args[1]);
      await context.reply({
        content: `Server queue limit set to **${updated.maxQueueSize}** upcoming tracks.`,
      });
      return;
    }

    if (subcommand === 'idle-timeout' || subcommand === 'idletimeout' || subcommand === 'timeout') {
      const updated = context.settingsService.setIdleTimeout(message.guildId, args[1]);
      await context.reply({
        content: `Idle voice disconnect timeout set to **${updated.idleDisconnectMinutes} minute(s)**.`,
      });
      return;
    }

    if (subcommand === 'request-channel' || subcommand === 'channel') {
      const rawTarget = args[1];
      if (!rawTarget) {
        throw new AppError(
          `Usage: \`${prefix}settings request-channel <#channel|channelId|clear>\`.`,
          { code: 'MISSING_CHANNEL' },
        );
      }

      if (['clear', 'none', 'off', 'reset'].includes(rawTarget.toLowerCase())) {
        context.settingsService.setRequestChannel(message.guildId, null);
        await context.reply({
          content: 'Cleared the configured request channel. Player cards will use the command channel.',
        });
        return;
      }

      const channelId = extractChannelId(message, rawTarget);
      context.settingsService.setRequestChannel(message.guildId, channelId);
      await context.reply({
        content: `Player notifications and cards will now be routed to <#${channelId}>.`,
      });
      return;
    }

    if (subcommand === 'autoplay') {
      const enabled = parseOnOff(
        args[1],
        `Usage: \`${prefix}settings autoplay <on|off>\`.`,
      );
      const updated = context.settingsService.setAutoplayDefault(message.guildId, enabled);
      await context.reply({
        content: `Default autoplay for new sessions set to **${updated.autoplayDefault ? 'On' : 'Off'}**.`,
      });
      return;
    }

    if (subcommand === 'permissions' || subcommand === 'perms') {
      const rule = args[1]?.toLowerCase();
      if (rule === 'requester-control' || rule === 'requester') {
        const enabled = parseOnOff(
          args[2],
          `Usage: \`${prefix}settings permissions requester-control <on|off>\`.`,
        );
        const updated = context.settingsService.setRequesterCanControl(message.guildId, enabled);
        await context.reply({
          content: `Requester own-track control set to **${updated.requesterCanControl ? 'On' : 'Off'}**.`,
        });
        return;
      }

      if (rule === 'dj-only' || rule === 'djonly') {
        const enabled = parseOnOff(
          args[2],
          `Usage: \`${prefix}settings permissions dj-only <on|off>\`.`,
        );
        const updated = context.settingsService.setDjOnly(message.guildId, enabled);
        await context.reply({
          content: `DJ-only playback control mode set to **${updated.featureToggles?.djOnly ? 'On' : 'Off'}**.`,
        });
        return;
      }

      throw new AppError(
        `Usage: \`${prefix}settings permissions <requester-control|dj-only> <on|off>\`.`,
        { code: 'INVALID_SUBCOMMAND' },
      );
    }

    if (subcommand === 'reset') {
      const updated = context.settingsService.resetSettings(message.guildId);
      context.playerService?.setTwentyFourSeven?.(message.guildId, false, { persist: false });
      await context.reply({
        embeds: [buildSettingsEmbed(updated, prefix, 'Server Settings Reset to Defaults')],
      });
      return;
    }

    throw new AppError(
      `Unknown settings option \`${subcommand}\`. Run \`${prefix}help settings\` for usage.`,
      { code: 'INVALID_SUBCOMMAND' },
    );
  },
};
