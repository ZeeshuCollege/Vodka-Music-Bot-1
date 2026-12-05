import { AppError } from '../../utils/errors.js';

export default {
  name: 'pause',
  aliases: [],
  category: 'music',
  description: 'Pause the currently playing track.',
  usage: 'pause',

  async execute(message, _args, context) {
    if (!context.playbackService) {
      throw new AppError('Audio playback service is not initialized.', { code: 'AUDIO_UNAVAILABLE' });
    }
    const track = await context.playbackService.pause(message);
    await context.reply(`Paused **${track.title}**.`);
  },
};
