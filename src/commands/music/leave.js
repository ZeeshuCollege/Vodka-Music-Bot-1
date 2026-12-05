import { AppError } from '../../utils/errors.js';

export default {
  name: 'leave',
  aliases: ['dc', 'disconnect'],
  category: 'music',
  description: 'Disconnect the bot from the voice channel and clear player resources.',
  usage: 'leave',

  async execute(message, _args, context) {
    if (!context.playbackService) {
      throw new AppError('Audio playback service is not initialized.', { code: 'AUDIO_UNAVAILABLE' });
    }
    await context.playbackService.leave(message);
    await context.reply('Disconnected from the voice channel.');
  },
};
