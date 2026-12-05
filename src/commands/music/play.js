import { DEFAULTS } from '../../../config/defaults.js';
import { AppError } from '../../utils/errors.js';
import { buildTrackEnqueuedMessage } from '../../ui/components/enqueuedCard.js';

export default {
  name: 'play',
  aliases: ['p'],
  category: 'music',
  description: 'Play a song or URL (YouTube, YouTube Music, SoundCloud, Bandcamp, or Spotify mirror link). Supports yt:, ytm:, sc:, bc: prefixes.',
  usage: 'play <song name, prefix:query, or URL>',
  cooldown: {
    userMs: DEFAULTS.PLAY_USER_COOLDOWN_MS,
    guildMs: DEFAULTS.PLAY_GUILD_COOLDOWN_MS,
  },

  /**
   * @param {import('discord.js').Message} message
   * @param {string[]} args
   * @param {{ playbackService?: import('../../services/playbackService.js').PlaybackService, reply: Function }} context
   */
  async execute(message, args, context) {
    if (!context.playbackService) {
      throw new AppError('Audio playback service is not initialized.', { code: 'AUDIO_UNAVAILABLE' });
    }

    const query = args.join(' ').trim();
    if (!query) {
      throw new AppError('Usage: `,play <song name or YouTube URL>`.', { code: 'MISSING_QUERY' });
    }

    const outcome = await context.playbackService.playQuery({ message, query });

    if (outcome.kind === 'playlist') {
      const truncatedNote =
        outcome.truncatedCount > 0
          ? ` (${outcome.truncatedCount} skipped due to queue limit)`
          : '';
      await context.reply(
        `Queued **${outcome.addedCount}** track(s) from **${outcome.playlistName}**${truncatedNote}.`,
      );
      return;
    }

    if (outcome.started) {
      return;
    }

    await context.reply(
      buildTrackEnqueuedMessage({
        guildId: message.guildId,
        queueItemId: outcome.queueItemId ?? '0',
        track: outcome.track,
        position: outcome.positionInQueue,
      }),
    );
  },
};
