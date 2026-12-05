import { AppError } from '../../utils/errors.js';

export default {
  name: 'remove',
  aliases: ['rm', 'del'],
  category: 'queue',
  description: 'Remove an upcoming track by its 1-based queue position.',
  usage: 'remove <position>',

  async execute(message, args, context) {
    if (!context.queueService) {
      throw new AppError('Queue service is not initialized.', { code: 'QUEUE_UNAVAILABLE' });
    }
    if (!args[0]) {
      throw new AppError('Usage: `,remove <position>` (example: `,remove 2`).', {
        code: 'MISSING_POSITION',
      });
    }
    const { position, track } = await context.queueService.remove(message, args[0]);
    await context.reply(`Removed **${track.title}** from position **#${position}**.`);
  },
};
