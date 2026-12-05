import { ContainerBuilder, MessageFlags, TextDisplayBuilder } from 'discord.js';
import { DEFAULTS } from '../../../config/defaults.js';
import { requireDjPermission } from '../../permissions/requireDj.js';
import { AppError, safeRespondInteraction } from '../../utils/errors.js';
import { ENQUEUED_CUSTOM_ID } from '../../ui/components/enqueuedCard.js';

/**
 * Checks whether a customId belongs to Track Enqueued card buttons.
 * @param {string} customId
 */
export function isEnqueuedControlId(customId) {
  return Object.values(ENQUEUED_CUSTOM_ID).some((prefix) => customId.startsWith(prefix));
}

function parseEnqueuedId(customId) {
  for (const [action, prefix] of Object.entries(ENQUEUED_CUSTOM_ID)) {
    if (customId.startsWith(prefix)) {
      const remainder = customId.slice(prefix.length);
      const [guildId, queueItemId] = remainder.split(':');
      if (guildId && queueItemId) {
        return { action, guildId, queueItemId };
      }
    }
  }
  return null;
}

function buildUpdatedEnqueuedStatus(text) {
  const container = new ContainerBuilder()
    .setAccentColor(DEFAULTS.EMBED_COLOR)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
    allowedMentions: { parse: [] },
  };
}

/**
 * Handles Play Now / Play Next / Remove buttons on the Track Enqueued card.
 * @param {import('discord.js').ButtonInteraction} interaction
 * @param {{
 *   playerService: import('../../services/playerService.js').PlayerService,
 *   nowPlayingController: import('../../ui/nowPlayingController.js').NowPlayingController,
 *   logger: import('pino').Logger
 * }} deps
 */
export async function handleEnqueuedControl(
  interaction,
  { playerService, nowPlayingController, settingsService, botOwnerId, logger },
) {
  const parsed = parseEnqueuedId(interaction.customId);
  if (!parsed || parsed.guildId !== interaction.guildId) {
    await safeRespondInteraction(
      interaction,
      { content: 'This track card is no longer valid.', ephemeral: true },
      logger,
    );
    return;
  }

  await playerService.withGuildLock(interaction.guildId, async () => {
    const player = playerService.requireActivePlayerForMember(interaction);
    const index = player.queue.tracks.findIndex(
      (t) => t?.userData?.queueItemId === parsed.queueItemId,
    );

    if (index === -1) {
      await safeRespondInteraction(
        interaction,
        { content: 'That track is no longer waiting in the queue.', ephemeral: true },
        logger,
      );
      return;
    }

    const track = player.queue.tracks[index];

    if (settingsService) {
      const settings = settingsService.getSettings(interaction.guildId);
      requireDjPermission(interaction, settings, {
        botOwnerId,
        targetTrack: track,
      });
    }

    if (parsed.action === 'REMOVE') {
      player.queue.remove(index);
      await interaction.update(
        buildUpdatedEnqueuedStatus(`✖ Removed **${track.title}** from the queue.`),
      );
      if (player.current) {
        await nowPlayingController.sendOrUpdate(player);
      }
      return;
    }

    if (parsed.action === 'PLAY_NEXT') {
      if (index > 0) {
        player.queue.move(index, 0);
      }
      await interaction.update(
        buildUpdatedEnqueuedStatus(`⏭ Moved **${track.title}** to play next (**Position #1**).`),
      );
      if (player.current) {
        await nowPlayingController.sendOrUpdate(player);
      }
      return;
    }

    if (parsed.action === 'PLAY_NOW') {
      const removed = player.queue.remove(index);
      if (!removed) {
        throw new AppError('That track is no longer in the queue.', { code: 'TRACK_NOT_FOUND' });
      }
      await interaction.update(
        buildUpdatedEnqueuedStatus(`▶ Playing **${removed.title}** now.`),
      );
      await player.play({ track: removed });
    }
  });
}
