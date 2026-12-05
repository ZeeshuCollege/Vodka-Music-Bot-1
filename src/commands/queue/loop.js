import { formatLoopLabel } from '../../ui/components/nowPlayingView.js';
import { AppError } from '../../utils/errors.js';

export default {
  name: 'loop',
  aliases: ['repeat'],
  category: 'queue',
  description: 'Cycle or set loop mode (`off`, `track`, or `queue`).',
  usage: 'loop [off|track|queue]',

  async execute(message, args, context) {
    if (!context.queueService) {
      throw new AppError('Queue service is not initialized.', { code: 'QUEUE_UNAVAILABLE' });
    }
    const mode = await context.queueService.setLoop(message, args[0]);
    await context.reply(`Loop mode set to **${formatLoopLabel(mode)}**.`);
  },
};
