import { AppError } from '../../utils/errors.js';

export default {
  name: 'skip',
  aliases: ['s', 'next'],
  category: 'music',
  description: 'Skip the current track.',
  usage: 'skip',

  async execute(message, _args, context) {
    if (!context.playbackService) {
      throw new AppError('Audio playback service is not initialized.', { code: 'AUDIO_UNAVAILABLE' });
    }
    const skipped = await context.playbackService.skip(message);
    await context.reply(`Skipped **${skipped.title}**.`);
  },
};
