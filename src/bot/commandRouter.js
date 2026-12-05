import { PermissionsBitField } from 'discord.js';
import { safeReplyMessage, toUserErrorMessage } from '../utils/errors.js';

/**
 * Parses a guild message into a command name and argument list when it starts with prefix.
 * @param {string} content
 * @param {string} prefix
 * @returns {{ commandName: string, args: string[] } | null}
 */
export function parsePrefixCommand(content, prefix) {
  if (typeof content !== 'string' || !content.startsWith(prefix)) {
    return null;
  }

  const body = content.slice(prefix.length).trim();
  if (!body) return null;

  const parts = body.split(/\s+/);
  const commandName = parts[0].toLowerCase();
  const args = parts.slice(1);

  return { commandName, args };
}

/**
 * Parses a guild message without a prefix into a candidate command name and arguments.
 * @param {string} content
 * @returns {{ commandName: string, args: string[] } | null}
 */
export function parseNoPrefixCommand(content) {
  if (typeof content !== 'string') {
    return null;
  }

  const body = content.trim();
  if (!body) return null;

  const parts = body.split(/\s+/);
  const commandName = parts[0].toLowerCase();
  const args = parts.slice(1);

  return { commandName, args };
}

/**
 * Creates a messageCreate handler that validates permissions and dispatches prefix/no-prefix commands.
 * @param {{
 *   env: Readonly<Record<string, unknown>>,
 *   logger: import('pino').Logger,
 *   audioAdapter?: import('../audio/audioAdapter.js').AudioAdapter,
 *   playerService?: import('../services/playerService.js').PlayerService,
 *   playbackService?: import('../services/playbackService.js').PlaybackService,
 *   queueService?: import('../services/queueService.js').QueueService,
 *   playlistService?: import('../services/playlistService.js').PlaylistService,
 *   settingsService?: import('../services/settingsService.js').SettingsService,
 *   noPrefixService?: import('../services/noPrefixService.js').NoPrefixService,
 *   personalRepo?: import('../database/repositories/personalRepository.js').PersonalRepository,
 *   getDatabaseStatus?: () => { connected: boolean, appliedMigrations?: number },
 *   nowPlayingController?: import('../ui/nowPlayingController.js').NowPlayingController,
 *   cooldownManager?: import('../utils/cooldowns.js').CooldownManager,
 *   searchStore?: import('../interactions/selects/searchSelect.js').SearchSessionStore,
 *   startedAt?: number
 * }} deps
 */
export function createCommandRouter({
  env,
  logger,
  audioAdapter,
  playerService,
  playbackService,
  queueService,
  playlistService,
  settingsService,
  noPrefixService,
  personalRepo,
  getDatabaseStatus,
  nowPlayingController,
  cooldownManager,
  searchStore,
  startedAt = Date.now(),
}) {
  const prefix = String(env.BOT_PREFIX);

  return async function handleMessageCreate(message) {
    if (!message || message.author?.bot) return;
    if (!message.inGuild()) return;

    let parsed = parsePrefixCommand(message.content, prefix);
    if (!parsed) {
      const botOwnerId = env.BOT_OWNER_ID ? String(env.BOT_OWNER_ID).trim() : '';
      const isBotOwner = Boolean(botOwnerId && message.author?.id === botOwnerId);
      const hasNp =
        isBotOwner || Boolean(noPrefixService?.hasNoPrefix?.(message.author?.id, message.guildId));
      if (!hasNp) return;

      parsed = parseNoPrefixCommand(message.content);
      if (!parsed) return;
    }

    const client = message.client;
    const resolvedName = client.aliases.get(parsed.commandName) ?? parsed.commandName;
    const command = client.commands.get(resolvedName);
    if (!command) return;

    const botMember = message.guild?.members?.me;
    const channelPerms = botMember ? message.channel?.permissionsFor?.(botMember) : null;
    if (channelPerms) {
      if (!channelPerms.has(PermissionsBitField.Flags.SendMessages)) {
        logger.warn(
          { guildId: message.guildId, channelId: message.channelId, command: resolvedName },
          'Missing SendMessages permission in channel',
        );
        return;
      }
      if (!channelPerms.has(PermissionsBitField.Flags.EmbedLinks)) {
        await safeReplyMessage(
          message,
          'I need the **Embed Links** permission in this channel to display command responses.',
          logger,
        );
        return;
      }
    }

    if (cooldownManager && command.cooldown) {
      const check = cooldownManager.consume({
        commandName: resolvedName,
        guildId: message.guildId,
        userId: message.author.id,
        userMs: command.cooldown.userMs,
        guildMs: command.cooldown.guildMs,
      });
      if (!check.allowed) {
        const seconds = Math.max(1, Math.ceil(check.retryAfterMs / 1000));
        await safeReplyMessage(
          message,
          `Slow down! Please wait **${seconds}s** before using \`${prefix}${resolvedName}\` again.`,
          logger,
        );
        return;
      }
    }

    const context = {
      env,
      logger,
      audioAdapter,
      playerService,
      playbackService,
      queueService,
      playlistService,
      settingsService,
      noPrefixService,
      personalRepo,
      getDatabaseStatus,
      nowPlayingController,
      searchStore,
      startedAt,
      reply: (payload) => safeReplyMessage(message, payload, logger),
    };

    try {
      await command.execute(message, parsed.args, context);
    } catch (error) {
      logger.error(
        {
          err: error,
          command: resolvedName,
          guildId: message.guildId,
          channelId: message.channelId,
        },
        'Prefix command execution failed',
      );
      await safeReplyMessage(message, toUserErrorMessage(error), logger);
    }
  };
}
