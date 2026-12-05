import { AppError } from '../../utils/errors.js';

export default {
  name: 'autoplay',
  aliases: ['ap'],
  category: 'music',
  description: 'Enable, disable, or toggle autoplay recommendations when the queue ends.',
  usage: 'autoplay [on|off]',

  async execute(message, args, context) {
    if (!context.playbackService) {
      throw new AppError('Audio playback service is not initialized.', { code: 'AUDIO_UNAVAILABLE' });
    }
    const enabled = await context.playbackService.setAutoplay(message, args[0]);
    await context.reply(
      enabled
        ? 'Autoplay is now **ON**. Related tracks will queue automatically when the queue ends.'
        : 'Autoplay is now **OFF**.',
    );
  },
};
