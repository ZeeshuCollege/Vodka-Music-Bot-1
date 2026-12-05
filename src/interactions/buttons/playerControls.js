import { formatDuration } from '../../utils/duration.js';
import { requireDjPermission } from '../../permissions/requireDj.js';
import { AppError, safeRespondInteraction } from '../../utils/errors.js';
import { NP_CUSTOM_ID, formatLoopLabel } from '../../ui/components/nowPlayingView.js';

const LOOP_CYCLE = ['off', 'track', 'queue'];
const SINGLE_TRACK_ACTIONS = new Set(['FILTER', 'PAUSE', 'SKIP']);

/**
 * Checks whether a customId belongs to Now Playing controls.
 * @param {string} customId
 */
export function isNowPlayingControlId(customId) {
  return Object.values(NP_CUSTOM_ID).some((prefix) => customId.startsWith(prefix));
}

/**
 * Extracts action prefix and guildId from a Now Playing customId.
 * @param {string} customId
 */
function parseControlId(customId) {
  for (const [action, prefix] of Object.entries(NP_CUSTOM_ID)) {
    if (customId.startsWith(prefix)) {
      return { action, guildId: customId.slice(prefix.length) };
    }
  }
  return null;
}

/**
 * Handles Now Playing button and filter-select interactions with click-time validation.
 * @param {import('discord.js').ButtonInteraction | import('discord.js').StringSelectMenuInteraction} interaction
 * @param {{
 *   audioAdapter: import('../../audio/audioAdapter.js').AudioAdapter,
 *   playerService: import('../../services/playerService.js').PlayerService,
 *   nowPlayingController: import('../../ui/nowPlayingController.js').NowPlayingController,
 *   personalStore: import('../../database/personalStore.js').PersonalStore,
 *   logger: import('pino').Logger
 * }} deps
 */
export async function handleNowPlayingControl(
  interaction,
  {
    audioAdapter,
    playerService,
    nowPlayingController,
    personalStore,
    settingsService,
    botOwnerId,
    logger,
  },
) {
  const parsed = parseControlId(interaction.customId);
  if (!parsed || parsed.guildId !== interaction.guildId) {
    await safeRespondInteraction(
      interaction,
      { content: 'This player control is no longer valid.', ephemeral: true },
      logger,
    );
    return;
  }

  const activePlayer = audioAdapter.getPlayer(interaction.guildId);
  if (!activePlayer || !activePlayer.current) {
    await safeRespondInteraction(
      interaction,
      { content: 'This player is no longer active.', ephemeral: true },
      logger,
    );
    return;
  }

  // Personal / read-only buttons (Queue, Save, Favourite) work without modifying playback
  if (parsed.action === 'SAVE') {
    const result = personalStore.saveTrack(interaction.user.id, activePlayer.current);
    await safeRespondInteraction(
      interaction,
      {
        content: result.alreadySaved
          ? `**${activePlayer.current.title}** is already in your saved tracks.`
          : `Saved **${activePlayer.current.title}** to your library.`,
        ephemeral: true,
      },
      logger,
    );
    return;
  }

  if (parsed.action === 'FAV') {
    const result = personalStore.toggleFavourite(interaction.user.id, activePlayer.current);
    await safeRespondInteraction(
      interaction,
      {
        content: result.favourited
          ? `Added **${activePlayer.current.title}** to your favourites.`
          : `Removed **${activePlayer.current.title}** from your favourites.`,
        ephemeral: true,
      },
      logger,
    );
    return;
  }

  if (parsed.action === 'QUEUE') {
    const upcoming = activePlayer.queue.tracks ?? [];
    const lines = [
      `**Now Playing:** ${activePlayer.current.title} (\`${formatDuration(activePlayer.current.duration, activePlayer.current.isStream)}\`)`,
    ];
    if (upcoming.length === 0) {
      lines.push('\nNo upcoming tracks in the queue.');
    } else {
      lines.push('\n**Up Next:**');
      upcoming.slice(0, 10).forEach((track, idx) => {
        lines.push(
          `**${idx + 1}.** ${track.title} (\`${formatDuration(track.duration, track.isStream)}\`)`,
        );
      });
      if (upcoming.length > 10) {
        lines.push(`*...and ${upcoming.length - 10} more track(s)*`);
      }
    }
    await safeRespondInteraction(interaction, { content: lines.join('\n'), ephemeral: true }, logger);
    return;
  }

  // Playback-modifying actions require the user to be in the same voice channel
  await playerService.withGuildLock(interaction.guildId, async () => {
    const player = playerService.requireActivePlayerForMember(interaction);
    if (!player.current) {
      throw new AppError('This player is no longer active.', { code: 'NO_ACTIVE_PLAYER' });
    }

    if (settingsService) {
      const settings = settingsService.getSettings(interaction.guildId);
      requireDjPermission(interaction, settings, {
        botOwnerId,
        targetTrack: SINGLE_TRACK_ACTIONS.has(parsed.action) ? player.current : null,
      });
    }

    if (parsed.action === 'FILTER' && interaction.isStringSelectMenu()) {
      const preset = interaction.values?.[0];
      if (!preset) return;

      await interaction.deferUpdate();
      player.filters.clear();
      if (preset !== 'reset') {
        player.filters.enable(preset);
      }
      await player.filters.apply();
      await nowPlayingController.sendOrUpdate(player);
      return;
    }

    if (parsed.action === 'PAUSE') {
      await interaction.deferUpdate();
      if (player.paused) {
        await player.resume();
      } else {
        await player.pause();
      }
      await nowPlayingController.sendOrUpdate(player);
      return;
    }

    if (parsed.action === 'SKIP') {
      await interaction.deferUpdate();
      await player.skip();
      return;
    }

    if (parsed.action === 'PREV') {
      if (!player.previous?.length) {
        await safeRespondInteraction(
          interaction,
          { content: 'There is no previous track in history yet.', ephemeral: true },
          logger,
        );
        return;
      }
      await interaction.deferUpdate();
      const wentBack = await player.back();
      if (!wentBack) {
        await safeRespondInteraction(
          interaction,
          { content: 'Could not go back to the previous track.', ephemeral: true },
          logger,
        );
      }
      return;
    }

    if (parsed.action === 'SHUFFLE') {
      if (player.queue.size < 2) {
        await safeRespondInteraction(
          interaction,
          { content: 'Need at least 2 upcoming tracks in the queue to shuffle.', ephemeral: true },
          logger,
        );
        return;
      }
      await interaction.deferUpdate();
      player.shuffle();
      await nowPlayingController.sendOrUpdate(player);
      return;
    }

    if (parsed.action === 'LOOP') {
      await interaction.deferUpdate();
      const currentIdx = LOOP_CYCLE.indexOf(player.loop || 'off');
      const nextLoop = LOOP_CYCLE[(currentIdx + 1) % LOOP_CYCLE.length];
      player.setLoop(nextLoop);
      await nowPlayingController.sendOrUpdate(player);
      await safeRespondInteraction(
        interaction,
        { content: `Loop mode set to **${formatLoopLabel(nextLoop)}**.`, ephemeral: true },
        logger,
      );
    }
  });
}
