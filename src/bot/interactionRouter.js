import {
  SEARCH_CUSTOM_ID_PREFIX,
  handleSearchSelectInteraction,
} from '../interactions/selects/searchSelect.js';
import {
  handleNowPlayingControl,
  isNowPlayingControlId,
} from '../interactions/buttons/playerControls.js';
import {
  handleEnqueuedControl,
  isEnqueuedControlId,
} from '../interactions/buttons/enqueuedControls.js';
import {
  handleQueueControl,
  isQueueControlId,
} from '../interactions/buttons/queueControls.js';
import { safeRespondInteraction, toUserErrorMessage } from '../utils/errors.js';

/**
 * Routes Discord component interactions (search select, Now Playing controls, Track Enqueued controls, Queue controls).
 * @param {{
 *   searchStore: import('../interactions/selects/searchSelect.js').SearchSessionStore,
 *   playbackService?: import('../services/playbackService.js').PlaybackService,
 *   queueService?: import('../services/queueService.js').QueueService,
 *   audioAdapter?: import('../audio/audioAdapter.js').AudioAdapter,
 *   playerService?: import('../services/playerService.js').PlayerService,
 *   nowPlayingController?: import('../ui/nowPlayingController.js').NowPlayingController,
 *   personalStore?: import('../database/personalStore.js').PersonalStore,
 *   logger: import('pino').Logger
 * }} deps
 */
export function createInteractionRouter({
  searchStore,
  playbackService,
  queueService,
  audioAdapter,
  playerService,
  nowPlayingController,
  personalStore,
  settingsService,
  botOwnerId,
  logger,
}) {
  return async function handleInteractionCreate(interaction) {
    const isSelect = interaction?.isStringSelectMenu?.();
    const isButton = interaction?.isButton?.();
    if (!isSelect && !isButton) return;

    const customId = interaction.customId ?? '';

    try {
      if (isSelect && customId.startsWith(SEARCH_CUSTOM_ID_PREFIX)) {
        if (!playbackService) {
          await safeRespondInteraction(
            interaction,
            { content: 'Audio playback service is not ready.', ephemeral: true },
            logger,
          );
          return;
        }
        await handleSearchSelectInteraction(interaction, {
          searchStore,
          playbackService,
          logger,
        });
        return;
      }

      if (isNowPlayingControlId(customId)) {
        if (!audioAdapter || !playerService || !nowPlayingController || !personalStore) {
          await safeRespondInteraction(
            interaction,
            { content: 'Player controls are not ready.', ephemeral: true },
            logger,
          );
          return;
        }
        await handleNowPlayingControl(interaction, {
          audioAdapter,
          playerService,
          nowPlayingController,
          personalStore,
          settingsService,
          botOwnerId,
          logger,
        });
        return;
      }

      if (isButton && isEnqueuedControlId(customId)) {
        if (!playerService || !nowPlayingController) {
          await safeRespondInteraction(
            interaction,
            { content: 'Queue controls are not ready.', ephemeral: true },
            logger,
          );
          return;
        }
        await handleEnqueuedControl(interaction, {
          playerService,
          nowPlayingController,
          settingsService,
          botOwnerId,
          logger,
        });
        return;
      }

      if (isButton && isQueueControlId(customId)) {
        if (!queueService) {
          await safeRespondInteraction(
            interaction,
            { content: 'Queue service is not ready.', ephemeral: true },
            logger,
          );
          return;
        }
        await handleQueueControl(interaction, { queueService, logger });
      }
    } catch (error) {
      logger.error(
        { err: error, customId, guildId: interaction.guildId },
        'Component interaction handling failed',
      );
      await safeRespondInteraction(
        interaction,
        { content: toUserErrorMessage(error), ephemeral: true },
        logger,
      );
    }
  };
}
