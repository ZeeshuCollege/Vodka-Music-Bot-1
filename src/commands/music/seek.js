import { formatDuration } from '../../utils/duration.js';
import { AppError } from '../../utils/errors.js';

export default {
  name: 'seek',
  aliases: [],
  category: 'music',
  description: 'Seek to a timestamp in the current track (e.g. 90 or 1:30).',
  usage: 'seek <seconds or mm:ss>',

  async execute(message, args, context) {
    if (!context.playbackService) {
      throw new AppError('Audio playback service is not initialized.', { code: 'AUDIO_UNAVAILABLE' });
    }
    if (!args[0]) {
      throw new AppError('Usage: `,seek <seconds or mm:ss>` (example: `,seek 1:30`).', {
        code: 'MISSING_SEEK_TIME',
      });
    }

    const { track, positionMs } = await context.playbackService.seek(message, args[0]);
    await context.reply(`Seeked **${track.title}** to \`${formatDuration(positionMs)}\`.`);
  },
};
