import { AppError } from '../../utils/errors.js';

export default {
  name: 'resume',
  aliases: ['unpause'],
  category: 'music',
  description: 'Resume paused playback.',
  usage: 'resume',

  async execute(message, _args, context) {
    if (!context.playbackService) {
      throw new AppError('Audio playback service is not initialized.', { code: 'AUDIO_UNAVAILABLE' });
    }
    const track = await context.playbackService.resume(message);
    await context.reply(`Resumed **${track.title}**.`);
  },
};
