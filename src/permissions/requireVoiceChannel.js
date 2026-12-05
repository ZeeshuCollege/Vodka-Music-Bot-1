import { PermissionsBitField } from 'discord.js';
import { AppError } from '../utils/errors.js';

/**
 * Ensures the invoking member is in a voice channel and returns it.
 * @param {import('discord.js').Message | import('discord.js').Interaction} source
 */
export function requireUserVoiceChannel(source) {
  const voiceChannel = source?.member?.voice?.channel;
  if (!voiceChannel) {
    throw new AppError('Join a voice channel first before using music controls.', {
      code: 'NOT_IN_VOICE',
    });
  }
  return voiceChannel;
}

/**
 * Ensures the bot has ViewChannel, Connect, and Speak permissions in the target voice channel.
 * @param {import('discord.js').VoiceBasedChannel} voiceChannel
 * @param {import('discord.js').GuildMember | null | undefined} botMember
 */
export function requireBotVoicePermissions(voiceChannel, botMember) {
  if (!botMember || typeof voiceChannel?.permissionsFor !== 'function') {
    return;
  }

  const perms = voiceChannel.permissionsFor(botMember);
  if (!perms) return;

  const required = [
    { flag: PermissionsBitField.Flags.ViewChannel, label: 'View Channels' },
    { flag: PermissionsBitField.Flags.Connect, label: 'Connect' },
    { flag: PermissionsBitField.Flags.Speak, label: 'Speak' },
  ];

  const missing = required
    .filter((entry) => !perms.has(entry.flag))
    .map((entry) => entry.label);

  if (missing.length > 0) {
    throw new AppError(
      `I am missing the required voice permission(s) in **${voiceChannel.name}**: ${missing.join(', ')}.`,
      { code: 'MISSING_VOICE_PERMISSIONS' },
    );
  }
}

/**
 * Ensures the user is in the same voice channel when the bot already has an active connection.
 * Does not auto-move the bot.
 * @param {import('discord.js').VoiceBasedChannel} userVoiceChannel
 * @param {string | null | undefined} botVoiceChannelId
 */
export function requireSameVoiceChannel(userVoiceChannel, botVoiceChannelId) {
  if (botVoiceChannelId && userVoiceChannel.id !== botVoiceChannelId) {
    throw new AppError(
      'You must be in the same voice channel as the bot to control playback.',
      { code: 'DIFFERENT_VOICE_CHANNEL' },
    );
  }
}
