import { PermissionsBitField } from 'discord.js';
import { AppError } from '../utils/errors.js';

/**
 * Ensures the invoking member has ManageGuild or Administrator permission (or is bot owner).
 * @param {import('discord.js').Message | import('discord.js').Interaction} source
 * @param {string | undefined} [botOwnerId]
 */
export function requireManageGuild(source, botOwnerId) {
  const userId = source?.author?.id ?? source?.user?.id;
  if (botOwnerId && userId === botOwnerId) {
    return true;
  }

  const perms = source?.member?.permissions;
  if (
    perms &&
    typeof perms.has === 'function' &&
    (perms.has(PermissionsBitField.Flags.ManageGuild) ||
      perms.has(PermissionsBitField.Flags.Administrator))
  ) {
    return true;
  }

  throw new AppError(
    'You need the **Manage Server** or **Administrator** permission to use this setting.',
    { code: 'MISSING_MANAGE_GUILD' },
  );
}
