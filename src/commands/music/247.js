import { requireManageGuild } from '../../permissions/requireManageGuild.js';
import { AppError } from '../../utils/errors.js';

export default {
  name: '247',
  aliases: ['24/7', 'stay'],
  category: 'music',
  description: 'Toggle 24/7 voice mode (keeps the bot in voice when the queue ends; Manage Server required).',
  usage: '247 [on|off]',

  async execute(message, args, context) {
    if (!context.playerService) {
      throw new AppError('Player service is not initialized.', { code: 'AUDIO_UNAVAILABLE' });
    }

    requireManageGuild(message, context.env?.BOT_OWNER_ID);

    let desired = null;
    if (args[0] !== undefined) {
      const normalized = args[0].trim().toLowerCase();
      if (['on', 'true', 'enable', 'enabled'].includes(normalized)) desired = true;
      else if (['off', 'false', 'disable', 'disabled'].includes(normalized)) desired = false;
      else {
        throw new AppError('Usage: `,247 [on|off]`.', { code: 'INVALID_TOGGLE' });
      }
    }

    const current = context.playerService.isTwentyFourSeven(message.guildId);
    const next = desired === null ? !current : desired;
    context.playerService.setTwentyFourSeven(message.guildId, next);

    await context.reply(
      next
        ? '24/7 mode is now **ON**. I will stay in voice when the queue ends (note: free hosting provider sleep/restart policies still apply).'
        : `24/7 mode is now **OFF**. I will leave after ${context.env?.IDLE_DISCONNECT_MINUTES ?? 5} minute(s) of inactivity.`,
    );
  },
};
