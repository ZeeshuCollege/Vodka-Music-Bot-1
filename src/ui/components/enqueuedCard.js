import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  ThumbnailBuilder,
} from 'discord.js';
import { DEFAULTS } from '../../../config/defaults.js';
import { formatDuration } from '../../utils/duration.js';

export const ENQUEUED_CUSTOM_ID = Object.freeze({
  PLAY_NOW: 'enq_playnow:',
  PLAY_NEXT: 'enq_playnext:',
  REMOVE: 'enq_remove:',
});

function escapeLinkLabel(text) {
  return String(text || 'Unknown Track').replace(/[[\]]/g, '');
}

/**
 * Builds the Discord Components v2 "Track Enqueued" card matching Screenshot 2.
 * @param {{
 *   guildId: string,
 *   queueItemId: string,
 *   track: {
 *     title?: string,
 *     author?: string,
 *     uri?: string | null,
 *     thumbnail?: string | null,
 *     duration?: number,
 *     isStream?: boolean,
 *     requester?: { username?: string, tag?: string }
 *   },
 *   position: number
 * }} params
 */
export function buildTrackEnqueuedMessage({ guildId, queueItemId, track, position }) {
  const safeTitle = escapeLinkLabel(track.title || 'Unknown Track');
  const titleLine = track.uri ? `**[${safeTitle}](${track.uri})**` : `**${safeTitle}**`;
  const requesterName = track.requester?.username || track.requester?.tag || track.author || 'Member';
  const durationLabel = formatDuration(track.duration, Boolean(track.isStream));

  const detailsText = new TextDisplayBuilder().setContent(
    `${titleLine}\n🎧 ${requesterName}\n🕒 Duration: **${durationLabel}**\n⚡ Position: **${position}**`,
  );

  const container = new ContainerBuilder()
    .setAccentColor(DEFAULTS.EMBED_COLOR)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent('💿 **Track Enqueued**'))
    .addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
    );

  const hasValidThumbnail =
    typeof track.thumbnail === 'string' && /^https?:\/\//i.test(track.thumbnail);

  if (hasValidThumbnail) {
    container.addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(detailsText)
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(track.thumbnail)),
    );
  } else {
    container.addTextDisplayComponents(detailsText);
  }

  const actions = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`${ENQUEUED_CUSTOM_ID.PLAY_NOW}${guildId}:${queueItemId}`)
      .setLabel('Play Now')
      .setEmoji('▶')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`${ENQUEUED_CUSTOM_ID.PLAY_NEXT}${guildId}:${queueItemId}`)
      .setLabel('Play Next')
      .setEmoji('⏭')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`${ENQUEUED_CUSTOM_ID.REMOVE}${guildId}:${queueItemId}`)
      .setLabel('Remove')
      .setEmoji('✖')
      .setStyle(ButtonStyle.Secondary),
  );

  container
    .addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
    )
    .addActionRowComponents(actions);

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
    allowedMentions: { parse: [] },
  };
}
