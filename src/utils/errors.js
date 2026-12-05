import { MessageFlags } from 'discord.js';

/**
 * Application-level error with a safe user-facing message.
 */
export class AppError extends Error {
  /**
   * @param {string} userMessage
   * @param {{ code?: string, cause?: unknown }} [options]
   */
  constructor(userMessage, options = {}) {
    super(userMessage, options.cause ? { cause: options.cause } : undefined);
    this.name = 'AppError';
    this.code = options.code ?? 'APP_ERROR';
    this.userMessage = userMessage;
    this.expose = true;
  }
}

/**
 * Extracts a safe user-facing error message without leaking stack traces or internals.
 * @param {unknown} error
 * @returns {string}
 */
export function toUserErrorMessage(error) {
  if (error instanceof AppError && error.expose) {
    return error.userMessage;
  }
  return 'Something went wrong while running that command. Please try again in a moment.';
}

/**
 * Safely replies to a Discord text message, falling back to channel.send if the original
 * message was deleted, and swallowing non-fatal Discord API errors cleanly.
 * @param {import('discord.js').Message} message
 * @param {string | import('discord.js').MessageReplyOptions} payload
 * @param {import('pino').Logger} [logger]
 */
export async function safeReplyMessage(message, payload, logger) {
  const options = typeof payload === 'string' ? { content: payload } : { ...payload };
  const replyOptions = {
    allowedMentions: { repliedUser: false },
    ...options,
  };

  try {
    return await message.reply(replyOptions);
  } catch (error) {
    // 10008 = Unknown Message (e.g. invoking message deleted before reply), 50035 can happen on invalid reference
    if (error?.code === 10008 && message.channel?.isSendable?.()) {
      try {
        return await message.channel.send(options);
      } catch (fallbackError) {
        logger?.warn({ err: fallbackError, channelId: message.channelId }, 'Failed fallback channel send');
        return null;
      }
    }
    logger?.warn({ err: error, channelId: message.channelId }, 'Failed to send message reply');
    return null;
  }
}

/**
 * Safely responds to a Discord interaction (for future slash commands / components).
 * Uses MessageFlags.Ephemeral instead of deprecated ephemeral boolean.
 * @param {import('discord.js').RepliableInteraction} interaction
 * @param {{ content?: string, embeds?: unknown[], components?: unknown[], ephemeral?: boolean }} payload
 * @param {import('pino').Logger} [logger]
 */
export async function safeRespondInteraction(interaction, payload, logger) {
  const { ephemeral = false, ...rest } = payload;
  const options = {
    ...rest,
    ...(ephemeral ? { flags: MessageFlags.Ephemeral } : {}),
  };

  try {
    if (interaction.deferred || interaction.replied) {
      return await interaction.followUp(options);
    }
    return await interaction.reply(options);
  } catch (error) {
    // 10062 = Unknown interaction (expired), 40060 = Interaction already acknowledged
    logger?.warn({ err: error, commandName: interaction.commandName }, 'Failed to respond to interaction');
    return null;
  }
}
