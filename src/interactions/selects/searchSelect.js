import crypto from 'node:crypto';
import {
  ActionRowBuilder,
  EmbedBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} from 'discord.js';
import { DEFAULTS } from '../../../config/defaults.js';
import { formatDuration } from '../../utils/duration.js';
import { AppError, safeRespondInteraction } from '../../utils/errors.js';
import { buildTrackEnqueuedMessage } from '../../ui/components/enqueuedCard.js';

export const SEARCH_CUSTOM_ID_PREFIX = 'search_pick:';
const SEARCH_TTL_MS = 60_000;
const MAX_PENDING_SEARCHES = 500;

/**
 * Truncates text safely to fit Discord select menu limits.
 * @param {string} text
 * @param {number} maxLen
 */
function truncate(text, maxLen) {
  const value = String(text || 'Unknown').trim();
  if (value.length <= maxLen) return value;
  return `${value.slice(0, Math.max(1, maxLen - 1))}…`;
}

/**
 * Bounded in-memory store for active `,search` result menus.
 */
export class SearchSessionStore {
  constructor({ ttlMs = SEARCH_TTL_MS, maxEntries = MAX_PENDING_SEARCHES } = {}) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
    /** @type {Map<string, { guildId: string, userId: string, tracks: unknown[], expiresAt: number }>} */
    this.sessions = new Map();
  }

  /**
   * Removes expired entries to keep memory bounded.
   */
  pruneExpired(now = Date.now()) {
    for (const [id, entry] of this.sessions.entries()) {
      if (entry.expiresAt <= now) {
        this.sessions.delete(id);
      }
    }
  }

  /**
   * Saves search results and returns the generated session ID.
   * @param {{ guildId: string, userId: string, tracks: unknown[] }} params
   */
  create({ guildId, userId, tracks }) {
    const now = Date.now();
    this.pruneExpired(now);

    while (this.sessions.size >= this.maxEntries) {
      const oldestKey = this.sessions.keys().next().value;
      if (!oldestKey) break;
      this.sessions.delete(oldestKey);
    }

    const sessionId = crypto.randomBytes(6).toString('hex');
    this.sessions.set(sessionId, {
      guildId,
      userId,
      tracks,
      expiresAt: now + this.ttlMs,
    });
    return sessionId;
  }

  /**
   * Retrieves a valid session or null if missing/expired.
   * @param {string} sessionId
   */
  get(sessionId) {
    const entry = this.sessions.get(sessionId);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.sessions.delete(sessionId);
      return null;
    }
    return entry;
  }

  delete(sessionId) {
    this.sessions.delete(sessionId);
  }

  clear() {
    this.sessions.clear();
  }
}

/**
 * Builds the search result embed and StringSelectMenu row.
 * @param {{ sessionId: string, query: string, tracks: import('moonlink.js').Track[] }} params
 */
export function buildSearchMessagePayload({ sessionId, query, tracks }) {
  const limited = tracks.slice(0, 5);
  const lines = limited.map((track, index) => {
    const duration = formatDuration(track.duration, track.isStream);
    const author = truncate(track.author || 'Unknown', 40);
    const title = truncate(track.title, 70);
    return `**${index + 1}.** ${title} — *${author}* (\`${duration}\`)`;
  });

  const embed = new EmbedBuilder()
    .setColor(DEFAULTS.EMBED_COLOR)
    .setTitle(`${DEFAULTS.BOT_NAME} — Search Results`)
    .setDescription(lines.join('\n'))
    .setFooter({ text: `Query: ${truncate(query, 80)} • Select a track within 60s` });

  const select = new StringSelectMenuBuilder()
    .setCustomId(`${SEARCH_CUSTOM_ID_PREFIX}${sessionId}`)
    .setPlaceholder('Choose a track to queue')
    .addOptions(
      limited.map((track, index) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(truncate(`${index + 1}. ${track.title}`, 100))
          .setDescription(
            truncate(
              `${track.author || 'Unknown'} • ${formatDuration(track.duration, track.isStream)}`,
              100,
            ),
          )
          .setValue(String(index)),
      ),
    );

  const row = new ActionRowBuilder().addComponents(select);
  return { embeds: [embed], components: [row] };
}

/**
 * Handles search result select menu interactions.
 * @param {import('discord.js').StringSelectMenuInteraction} interaction
 * @param {{
 *   searchStore: SearchSessionStore,
 *   playbackService: import('../../services/playbackService.js').PlaybackService,
 *   logger: import('pino').Logger
 * }} deps
 */
export async function handleSearchSelectInteraction(
  interaction,
  { searchStore, playbackService, logger },
) {
  const sessionId = interaction.customId.slice(SEARCH_CUSTOM_ID_PREFIX.length);
  const session = searchStore.get(sessionId);

  if (!session || session.guildId !== interaction.guildId) {
    await safeRespondInteraction(
      interaction,
      { content: 'This search menu has expired. Run `,search` again.', ephemeral: true },
      logger,
    );
    return;
  }

  if (session.userId !== interaction.user.id) {
    await safeRespondInteraction(
      interaction,
      { content: 'Only the person who ran `,search` can pick from this menu.', ephemeral: true },
      logger,
    );
    return;
  }

  const pickedIndex = Number(interaction.values?.[0]);
  const track = Number.isInteger(pickedIndex) ? session.tracks[pickedIndex] : undefined;
  if (!track) {
    throw new AppError('Invalid search selection.', { code: 'INVALID_SELECTION' });
  }

  await interaction.deferUpdate();
  const outcome = await playbackService.playSelectedTrack({ interaction, track });
  searchStore.delete(sessionId);

  if (!outcome.started && interaction.channel?.isSendable?.()) {
    await interaction.deleteReply().catch(() => {});
    await interaction.channel.send(
      buildTrackEnqueuedMessage({
        guildId: interaction.guildId,
        queueItemId: outcome.queueItemId ?? '0',
        track,
        position: outcome.positionInQueue,
      }),
    );
    return;
  }

  const statusText = outcome.started
    ? `Playing **${track.title}** (${formatDuration(track.duration, track.isStream)}).`
    : `Queued **${track.title}** at position **#${outcome.positionInQueue}**.`;

  await interaction.editReply({
    content: statusText,
    embeds: [],
    components: [],
  });
}
