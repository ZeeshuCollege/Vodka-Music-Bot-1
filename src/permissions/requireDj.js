import { PermissionsBitField } from 'discord.js';
import { AppError } from '../utils/errors.js';

/**
 * Checks server-side whether a member holds Bot Owner, Administrator/ManageGuild,
 * or any configured DJ role ID (never trusts role names or client payloads).
 * @param {import('discord.js').Message | import('discord.js').Interaction} source
 * @param {{ djRoleIds?: string[] } | null | undefined} settings
 * @param {string | undefined} [botOwnerId]
 * @returns {boolean}
 */
export function hasDjPermission(source, settings, botOwnerId) {
  const userId = source?.author?.id ?? source?.user?.id;
  if (botOwnerId && userId === botOwnerId) {
    return true;
  }

  const perms = source?.member?.permissions;
  if (
    perms &&
    typeof perms.has === 'function' &&
    (perms.has(PermissionsBitField.Flags.Administrator) ||
      perms.has(PermissionsBitField.Flags.ManageGuild))
  ) {
    return true;
  }

  const djRoleIds = settings?.djRoleIds ?? [];
  if (djRoleIds.length === 0) {
    return false;
  }

  const memberRoles = source?.member?.roles;
  if (memberRoles?.cache && typeof memberRoles.cache.has === 'function') {
    return djRoleIds.some((roleId) => memberRoles.cache.has(roleId));
  }
  if (Array.isArray(memberRoles)) {
    return djRoleIds.some((roleId) => memberRoles.includes(roleId));
  }

  return false;
}

/**
 * Enforces DJ / Admin / Requester-own-track access rules on privileged playback or queue actions.
 * When a guild has no DJ roles configured and djOnly is false, normal VC members retain access.
 * @param {import('discord.js').Message | import('discord.js').Interaction} source
 * @param {{
 *   djRoleIds?: string[],
 *   requesterCanControl?: boolean,
 *   featureToggles?: { djOnly?: boolean }
 * } | null | undefined} settings
 * @param {{
 *   botOwnerId?: string,
 *   targetTrack?: { requester?: { id?: string } } | null
 * }} [options]
 */
export function requireDjPermission(source, settings, options = {}) {
  const djConfigured = (settings?.djRoleIds?.length ?? 0) > 0;
  const djOnly = Boolean(settings?.featureToggles?.djOnly);

  if (!djConfigured && !djOnly) {
    return true;
  }

  if (hasDjPermission(source, settings, options.botOwnerId)) {
    return true;
  }

  const userId = source?.author?.id ?? source?.user?.id;
  if (
    options.targetTrack &&
    settings?.requesterCanControl !== false &&
    userId &&
    options.targetTrack.requester?.id === userId
  ) {
    return true;
  }

  throw new AppError(
    'This action requires a configured **DJ role** or **Manage Server** permission.',
    { code: 'MISSING_DJ_ROLE' },
  );
}

/**
 * Ensures the invoking user is the configured BOT_OWNER_ID.
 * @param {import('discord.js').Message | import('discord.js').Interaction} source
 * @param {string | undefined} botOwnerId
 */
export function requireBotOwner(source, botOwnerId) {
  const userId = source?.author?.id ?? source?.user?.id;
  if (!botOwnerId || userId !== botOwnerId) {
    throw new AppError('This command is restricted to the bot owner.', {
      code: 'OWNER_ONLY',
    });
  }
  return true;
}
