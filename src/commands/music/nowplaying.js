import { AppError } from '../../utils/errors.js';

export default {
  name: 'nowplaying',
  aliases: [],
  category: 'music',
  description: 'Show or refresh the interactive Now Playing card for the current track.',
  usage: 'nowplaying',

  async execute(message, _args, context) {
    if (!context.audioAdapter || !context.nowPlayingController) {
      throw new AppError('Audio subsystem is not initialized.', { code: 'AUDIO_UNAVAILABLE' });
    }

    const player = context.audioAdapter.getPlayer(message.guildId);
    if (!player || !player.current) {
      throw new AppError('Nothing is currently playing in this server.', {
        code: 'NOTHING_PLAYING',
      });
    }

    if (message.channelId && player.textChannelId !== message.channelId) {
      player.setTextChannelId(message.channelId);
    }

    await context.nowPlayingController.sendOrUpdate(player, player.current, { forceNew: true });
  },
};
