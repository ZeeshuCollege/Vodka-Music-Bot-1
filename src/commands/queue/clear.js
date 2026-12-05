import { buildClearConfirmPayload } from '../../interactions/buttons/queueControls.js';
import { AppError } from '../../utils/errors.js';

export default {
  name: 'clear',
  aliases: [],
  category: 'queue',
  description: 'Clear all upcoming tracks (asks for confirmation on larger queues).',
  usage: 'clear',

  async execute(message, _args, context) {
    if (!context.queueService) {
      throw new AppError('Queue service is not initialized.', { code: 'QUEUE_UNAVAILABLE' });
    }

    const { needsConfirmation, count } = context.queueService.checkClearNeedsConfirmation(message);
    if (needsConfirmation) {
      await context.reply(
        buildClearConfirmPayload({
          guildId: message.guildId,
          userId: message.author.id,
          count,
        }),
      );
      return;
    }

    const clearedCount = await context.queueService.clear(message);
    await context.reply(`Cleared **${clearedCount}** upcoming track(s) from the queue.`);
  },
};
