import { DEFAULTS } from '../../../config/defaults.js';
import { buildSearchMessagePayload } from '../../interactions/selects/searchSelect.js';
import { requireBotVoicePermissions, requireSameVoiceChannel, requireUserVoiceChannel } from '../../permissions/requireVoiceChannel.js';
import { AppError } from '../../utils/errors.js';

export default {
  name: 'search',
  aliases: ['find'],
  category: 'music',
  description: 'Search tracks (supports yt:, ytm:, sc:, bc: prefixes) and pick one from a menu.',
  usage: 'search <song name or prefix:query>',
  cooldown: {
    userMs: DEFAULTS.SEARCH_USER_COOLDOWN_MS,
    guildMs: DEFAULTS.SEARCH_GUILD_COOLDOWN_MS,
  },

  /**
   * @param {import('discord.js').Message} message
   * @param {string[]} args
   * @param {{
   *   playbackService?: import('../../services/playbackService.js').PlaybackService,
   *   audioAdapter?: import('../../audio/audioAdapter.js').AudioAdapter,
   *   searchStore?: import('../../interactions/selects/searchSelect.js').SearchSessionStore,
   *   reply: Function
   * }} context
   */
  async execute(message, args, context) {
    if (!context.playbackService || !context.searchStore || !context.audioAdapter) {
      throw new AppError('Audio playback service is not initialized.', { code: 'AUDIO_UNAVAILABLE' });
    }

    const query = args.join(' ').trim();
    if (!query) {
      throw new AppError('Usage: `,search <song name>`.', { code: 'MISSING_QUERY' });
    }

    // Validate voice access upfront without auto-joining or auto-playing
    const userVoiceChannel = requireUserVoiceChannel(message);
    requireBotVoicePermissions(userVoiceChannel, message.guild?.members?.me);
    const activePlayer = context.audioAdapter.getPlayer(message.guildId);
    const botVoiceId = message.guild?.members?.me?.voice?.channelId ?? activePlayer?.voiceChannelId;
    requireSameVoiceChannel(userVoiceChannel, botVoiceId);

    const requester = {
      id: message.author.id,
      tag: message.author.tag,
      username: message.author.username,
    };

    const { result } = await context.playbackService.resolveQuery({ query, requester });
    const tracks = result.tracks.slice(0, 5);
    const sessionId = context.searchStore.create({
      guildId: message.guildId,
      userId: message.author.id,
      tracks,
    });

    const payload = buildSearchMessagePayload({ sessionId, query, tracks });
    await context.reply(payload);
  },
};
