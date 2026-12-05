import { DEFAULTS } from '../../../config/defaults.js';
import { AppError } from '../../utils/errors.js';

export default {
  name: 'volume',
  aliases: ['vol', 'v'],
  category: 'music',
  description: `Show or set the player volume (${DEFAULTS.MIN_VOLUME}-${DEFAULTS.MAX_VOLUME}).`,
  usage: 'volume [0-100]',

  async execute(message, args, context) {
    if (!context.playbackService || !context.playerService) {
      throw new AppError('Audio playback service is not initialized.', { code: 'AUDIO_UNAVAILABLE' });
    }

    if (!args.length) {
      const player = context.playerService.requireActivePlayerForMember(message);
      await context.reply(`Current volume is **${player.volume}%**.`);
      return;
    }

    const updated = await context.playbackService.setVolume(message, args[0]);
    await context.reply(`Volume set to **${updated}%**.`);
  },
};
