import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
} from 'discord.js';
import { DEFAULTS } from '../../../config/defaults.js';
import { formatDuration } from '../../utils/duration.js';
import { safeRespondInteraction } from '../../utils/errors.js';
import { formatLoopLabel } from '../../ui/components/nowPlayingView.js';

export const QUEUE_CUSTOM_ID = Object.freeze({
  PAGE: 'queue_page:',
  CLEAR_CONFIRM: 'clear_confirm:',
  CLEAR_CANCEL: 'clear_cancel:',
});

/**
 * Checks whether a customId belongs to queue pagination or clear confirmation controls.
 * @param {string} customId
 */
export function isQueueControlId(customId) {
  return Object.values(QUEUE_CUSTOM_ID).some((prefix) => customId.startsWith(prefix));
}

function truncateText(text, maxLen = 55) {
  const value = String(text || 'Unknown').trim();
  if (value.length <= maxLen) return value;
  return `${value.slice(0, maxLen - 1)}…`;
}

/**
 * Builds the paginated Queue embed + Prev/Next buttons.
 * @param {{
 *   guildId: string,
 *   userId: string,
 *   snapshot: ReturnType<import('../../services/queueService.js').QueueService['getQueuePage']>
 * }} params
 */
export function buildQueueMessagePayload({ guildId, userId, snapshot }) {
  const { current, items, page, totalPages, totalTracks, totalDurationMs, loop, volume } = snapshot;

  const currentLine = current
    ? `**Now Playing:** ${current.uri ? `[${truncateText(current.title, 65)}](${current.uri})` : truncateText(current.title, 65)} (\`${formatDuration(current.duration, Boolean(current.isStream))}\`) • ${current.requester?.id ? `<@${current.requester.id}>` : 'Unknown'}`
    : '**Now Playing:** Nothing';

  const upcomingLines =
    items.length > 0
      ? items.map(({ position, track }) => {
          const duration = formatDuration(track.duration, Boolean(track.isStream));
          const req = track.requester?.id ? `<@${track.requester.id}>` : 'Unknown';
          const title = track.uri
            ? `[${truncateText(track.title, 50)}](${track.uri})`
            : truncateText(track.title, 50);
          return `\`${position}.\` ${title} (\`${duration}\`) • ${req}`;
        })
      : ['*No upcoming tracks in the queue.*'];

  const embed = new EmbedBuilder()
    .setColor(DEFAULTS.EMBED_COLOR)
    .setTitle(`${DEFAULTS.BOT_NAME} — Queue`)
    .setDescription(`${currentLine}\n\n**Up Next:**\n${upcomingLines.join('\n')}`)
    .setFooter({
      text: `Page ${page}/${totalPages} • ${totalTracks} upcoming (${formatDuration(totalDurationMs)}) • Loop: ${formatLoopLabel(loop)} • Vol: ${volume}%`,
    });

  if (totalPages <= 1) {
    return { embeds: [embed], components: [] };
  }

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`${QUEUE_CUSTOM_ID.PAGE}${guildId}:${userId}:${page - 1}`)
      .setLabel('Previous')
      .setEmoji('◀')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page <= 1),
    new ButtonBuilder()
      .setCustomId(`${QUEUE_CUSTOM_ID.PAGE}${guildId}:${userId}:${page + 1}`)
      .setLabel('Next')
      .setEmoji('▶')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page >= totalPages),
  );

  return { embeds: [embed], components: [row] };
}

/**
 * Builds the confirmation prompt payload for `,clear` when exceeding threshold.
 * @param {{ guildId: string, userId: string, count: number }} params
 */
export function buildClearConfirmPayload({ guildId, userId, count }) {
  const embed = new EmbedBuilder()
    .setColor(DEFAULTS.EMBED_COLOR)
    .setTitle(`${DEFAULTS.BOT_NAME} — Confirm Clear`)
    .setDescription(
      `You are about to remove **${count}** upcoming track(s) from the queue. Are you sure?`,
    );

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`${QUEUE_CUSTOM_ID.CLEAR_CONFIRM}${guildId}:${userId}`)
      .setLabel(`Clear ${count} Tracks`)
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(`${QUEUE_CUSTOM_ID.CLEAR_CANCEL}${guildId}:${userId}`)
      .setLabel('Cancel')
      .setStyle(ButtonStyle.Secondary),
  );

  return { embeds: [embed], components: [row] };
}

/**
 * Handles queue pagination and clear confirmation button interactions.
 * @param {import('discord.js').ButtonInteraction} interaction
 * @param {{
 *   queueService: import('../../services/queueService.js').QueueService,
 *   logger: import('pino').Logger
 * }} deps
 */
export async function handleQueueControl(interaction, { queueService, logger }) {
  const customId = interaction.customId;

  if (customId.startsWith(QUEUE_CUSTOM_ID.PAGE)) {
    const parts = customId.slice(QUEUE_CUSTOM_ID.PAGE.length).split(':');
    const [guildId, ownerUserId, rawPage] = parts;
    if (!guildId || guildId !== interaction.guildId) {
      await safeRespondInteraction(
        interaction,
        { content: 'This queue view is no longer valid.', ephemeral: true },
        logger,
      );
      return;
    }
    if (ownerUserId !== interaction.user.id) {
      await safeRespondInteraction(
        interaction,
        { content: 'Run `,queue` yourself to browse pages.', ephemeral: true },
        logger,
      );
      return;
    }

    const snapshot = queueService.getQueuePage(guildId, Number(rawPage));
    const payload = buildQueueMessagePayload({ guildId, userId: ownerUserId, snapshot });
    await interaction.update(payload);
    return;
  }

  if (customId.startsWith(QUEUE_CUSTOM_ID.CLEAR_CANCEL)) {
    const [guildId, ownerUserId] = customId
      .slice(QUEUE_CUSTOM_ID.CLEAR_CANCEL.length)
      .split(':');
    if (guildId !== interaction.guildId || ownerUserId !== interaction.user.id) {
      await safeRespondInteraction(
        interaction,
        { content: 'Only the person who ran `,clear` can cancel it.', ephemeral: true },
        logger,
      );
      return;
    }
    await interaction.update({
      content: 'Queue clear cancelled.',
      embeds: [],
      components: [],
    });
    return;
  }

  if (customId.startsWith(QUEUE_CUSTOM_ID.CLEAR_CONFIRM)) {
    const [guildId, ownerUserId] = customId
      .slice(QUEUE_CUSTOM_ID.CLEAR_CONFIRM.length)
      .split(':');
    if (guildId !== interaction.guildId || ownerUserId !== interaction.user.id) {
      await safeRespondInteraction(
        interaction,
        { content: 'Only the person who ran `,clear` can confirm it.', ephemeral: true },
        logger,
      );
      return;
    }

    const clearedCount = await queueService.clear(interaction);
    await interaction.update({
      content: `Cleared **${clearedCount}** upcoming track(s) from the queue.`,
      embeds: [],
      components: [],
    });
  }
}
