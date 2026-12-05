import { AppError } from '../../utils/errors.js';

export default {
  name: 'shuffle',
  aliases: [],
  category: 'queue',
  description: 'Shuffle upcoming tracks without affecting the current track.',
  usage: 'shuffle',

  async execute(message, _args, context) {
    if (!context.queueService) {
      throw new AppError('Queue service is not initialized.', { code: 'QUEUE_UNAVAILABLE' });
    }
    const count = await context.queueService.shuffle(message);
    await context.reply(`Shuffled **${count}** upcoming track(s).`);
  },
};
