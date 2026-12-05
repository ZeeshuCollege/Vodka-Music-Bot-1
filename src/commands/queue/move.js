import { AppError } from '../../utils/errors.js';

export default {
  name: 'move',
  aliases: ['mv'],
  category: 'queue',
  description: 'Move a queued track from one 1-based position to another.',
  usage: 'move <from> <to>',

  async execute(message, args, context) {
    if (!context.queueService) {
      throw new AppError('Queue service is not initialized.', { code: 'QUEUE_UNAVAILABLE' });
    }
    if (!args[0] || !args[1]) {
      throw new AppError('Usage: `,move <from> <to>` (example: `,move 3 1`).', {
        code: 'MISSING_POSITION',
      });
    }
    const { fromPos, toPos, track } = await context.queueService.move(message, args[0], args[1]);
    await context.reply(`Moved **${track.title}** from **#${fromPos}** to **#${toPos}**.`);
  },
};
