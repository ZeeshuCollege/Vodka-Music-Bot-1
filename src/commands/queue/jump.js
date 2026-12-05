import { AppError } from '../../utils/errors.js';

export default {
  name: 'jump',
  aliases: ['skipto'],
  category: 'queue',
  description: 'Skip ahead to a 1-based position in the queue.',
  usage: 'jump <position>',

  async execute(message, args, context) {
    if (!context.queueService) {
      throw new AppError('Queue service is not initialized.', { code: 'QUEUE_UNAVAILABLE' });
    }
    if (!args[0]) {
      throw new AppError('Usage: `,jump <position>` (example: `,jump 3`).', {
        code: 'MISSING_POSITION',
      });
    }
    const { position, track } = await context.queueService.jump(message, args[0]);
    await context.reply(`Jumped to **#${position}**: **${track.title}**.`);
  },
};
