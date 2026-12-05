import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextDisplayBuilder,
} from 'discord.js';
import { DEFAULTS } from '../../../config/defaults.js';
import { renderNowPlayingBanner } from '../cards/nowPlayingCard.js';

export const NP_CUSTOM_ID = Object.freeze({
  FILTER: 'np_filter:',
  PREV: 'np_prev:',
  PAUSE: 'np_pause:',
  SHUFFLE: 'np_shuffle:',
  SKIP: 'np_skip:',
  LOOP: 'np_loop:',
  QUEUE: 'np_queue:',
  SAVE: 'np_save:',
  FAV: 'np_fav:',
});

export const FILTER_PRESETS = Object.freeze([
  { id: 'reset', label: 'Clear Filters', description: 'Disable all active audio filters' },
  { id: 'bassboost-medium', label: 'Bass Boost', description: 'Warm boosted low frequencies' },
  { id: 'nightcore', label: 'Nightcore', description: 'Faster tempo and higher pitch' },
  { id: 'vaporwave', label: 'Vaporwave', description: 'Slowed tempo and deeper pitch' },
  { id: '8d', label: '8D Audio', description: 'Rotating spatial stereo effect' },
  { id: 'karaoke', label: 'Karaoke', description: 'Reduced center vocal frequencies' },
  { id: 'pop', label: 'Pop EQ', description: 'Bright vocals and punchy lows' },
  { id: 'soft', label: 'Soft EQ', description: 'Gentle high-frequency rolloff' },
  { id: 'double-time', label: 'Double Time', description: '1.5x playback speed' },
]);

/**
 * Formats Moonlink loop state into display text matching Screenshot 1.
 * @param {string | undefined} loop
 */
export function formatLoopLabel(loop) {
  switch (loop) {
    case 'track':
      return 'Track';
    case 'queue':
      return 'Queue';
    default:
      return 'None';
  }
}

/**
 * Escapes Discord markdown brackets inside link titles safely.
 * @param {string} text
 */
function escapeLinkLabel(text) {
  return String(text || 'Unknown Track').replace(/[[\]]/g, '');
}

/**
 * Builds the Discord Components v2 payload (ContainerBuilder + PNG banner) matching Screenshot 1.
 * @param {{
 *   guildId: string,
 *   player: {
 *     volume?: number,
 *     loop?: string,
 *     paused?: boolean,
 *     queue?: { size?: number },
 *     filters?: { enabled?: string[] }
 *   },
 *   track: {
 *     title?: string,
 *     author?: string,
 *     uri?: string | null,
 *     thumbnail?: string | null,
 *     sourceName?: string,
 *     duration?: number,
 *     position?: number,
 *     isStream?: boolean,
 *     requester?: { username?: string, tag?: string }
 *   },
 *   bannerBuffer?: Buffer
 * }} params
 */
export async function buildNowPlayingMessage({ guildId, player, track, bannerBuffer }) {
  const volume = Number.isFinite(player?.volume) ? Math.round(player.volume) : 50;
  const loopLabel = formatLoopLabel(player?.loop);
  const queueCount = player?.queue?.size ?? 0;
  const activeFilters = player?.filters?.enabled ?? [];
  const activeFilter = activeFilters[0] ?? null;

  const requesterName = track.requester?.username || track.requester?.tag || 'Member';
  const pngBuffer =
    bannerBuffer ??
    (await renderNowPlayingBanner({
      title: track.title || 'Unknown Track',
      author: track.author || 'Unknown Artist',
      sourceName: track.sourceName || 'youtube',
      requesterName,
      thumbnail: track.thumbnail,
      positionMs: track.position ?? 0,
      durationMs: track.duration ?? 0,
      isStream: Boolean(track.isStream),
    }));

  const safeTitle = escapeLinkLabel(track.title || 'Unknown Track');
  const titleLine = track.uri ? `**[${safeTitle}](${track.uri})**` : `**${safeTitle}**`;
  const artistLine = `🎧 ${track.author || 'Unknown Artist'}`;
  const statsLine = `🔊 ${volume}%  •  🔁 ${loopLabel}  •  🎚️ ${queueCount} in queue`;

  const filterSelect = new StringSelectMenuBuilder()
    .setCustomId(`${NP_CUSTOM_ID.FILTER}${guildId}`)
    .setPlaceholder(activeFilter ? `Filter: ${activeFilter}` : 'Select a filter...')
    .addOptions(
      FILTER_PRESETS.map((preset) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(preset.label)
          .setDescription(preset.description)
          .setValue(preset.id)
          .setDefault(activeFilter === preset.id),
      ),
    );

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`${NP_CUSTOM_ID.PREV}${guildId}`)
      .setEmoji('⏮️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`${NP_CUSTOM_ID.PAUSE}${guildId}`)
      .setEmoji(player?.paused ? '▶️' : '⏸️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`${NP_CUSTOM_ID.SHUFFLE}${guildId}`)
      .setEmoji('🔀')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`${NP_CUSTOM_ID.SKIP}${guildId}`)
      .setEmoji('⏭️')
      .setStyle(ButtonStyle.Secondary),
  );

  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`${NP_CUSTOM_ID.LOOP}${guildId}`)
      .setEmoji('🔁')
      .setStyle(player?.loop && player.loop !== 'off' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`${NP_CUSTOM_ID.QUEUE}${guildId}`)
      .setEmoji('🎚️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`${NP_CUSTOM_ID.SAVE}${guildId}`)
      .setEmoji('💾')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`${NP_CUSTOM_ID.FAV}${guildId}`)
      .setEmoji('❤️')
      .setStyle(ButtonStyle.Secondary),
  );

  const container = new ContainerBuilder()
    .setAccentColor(DEFAULTS.EMBED_COLOR)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent('💿 **Now Playing...**'))
    .addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(
        new MediaGalleryItemBuilder().setURL('attachment://now-playing.png'),
      ),
    )
    .addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`${titleLine}\n${artistLine}\n\n${statsLine}`),
    )
    .addActionRowComponents(new ActionRowBuilder().addComponents(filterSelect))
    .addActionRowComponents(row1)
    .addActionRowComponents(row2);

  const attachment = new AttachmentBuilder(pngBuffer, { name: 'now-playing.png' });

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
    files: [attachment],
    allowedMentions: { parse: [] },
  };
}
