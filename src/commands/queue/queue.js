import { buildQueueMessagePayload } from '../../interactions/buttons/queueControls.js';
import { AppError } from '../../utils/errors.js';

export default {
  name: 'queue',
  aliases: ['q'],
  category: 'queue',
  description: 'Display the current track and upcoming queue with pagination.',
  usage: 'queue [page]',

  async execute(message, args, context) {
    if (!context.queueService) {
      throw new AppError('Queue service is not initialized.', { code: 'QUEUE_UNAVAILABLE' });
    }

    let page = 1;
    if (args[0] !== undefined) {
      if (!/^\d+$/.test(args[0])) {
        throw new AppError('Page number must be a positive whole number.', {
          code: 'INVALID_PAGE',
        });
      }
      page = Number(args[0]);
    }

    const snapshot = context.queueService.getQueuePage(message.guildId, page);
    const payload = buildQueueMessagePayload({
      guildId: message.guildId,
      userId: message.author.id,
      snapshot,
    });
    await context.reply(payload);
  },
};
