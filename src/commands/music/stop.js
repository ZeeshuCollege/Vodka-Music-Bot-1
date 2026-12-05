import { AppError } from '../../utils/errors.js';

export default {
  name: 'stop',
  aliases: [],
  category: 'music',
  description: 'Stop playback and clear the active queue.',
  usage: 'stop',

  async execute(message, _args, context) {
    if (!context.playbackService) {
      throw new AppError('Audio playback service is not initialized.', { code: 'AUDIO_UNAVAILABLE' });
    }
    const { clearedCount } = await context.playbackService.stop(message);
    await context.reply(
      clearedCount > 0
        ? `Stopped playback and cleared **${clearedCount}** queued track(s).`
        : 'Stopped playback.',
    );
  },
};
