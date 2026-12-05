import { AppError } from '../../utils/errors.js';

export default {
  name: 'back',
  aliases: ['previous', 'prev'],
  category: 'queue',
  description: 'Return to the previously played track if history allows.',
  usage: 'back',

  async execute(message, _args, context) {
    if (!context.queueService) {
      throw new AppError('Queue service is not initialized.', { code: 'QUEUE_UNAVAILABLE' });
    }
    await context.queueService.back(message);
  },
};
