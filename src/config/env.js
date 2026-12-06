import dotenv from 'dotenv';
import { z } from 'zod';
import { DEFAULTS } from '../../config/defaults.js';

const snowflakeSchema = z
  .string()
  .trim()
  .regex(/^\d{17,20}$/, 'Must be a valid Discord snowflake ID (17-20 digits)');

/**
 * Converts empty strings to undefined so optional env vars fall back cleanly.
 * @param {unknown} value
 * @returns {unknown}
 */
function emptyToUndefined(value) {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
}

const optionalSnowflake = z.preprocess(emptyToUndefined, snowflakeSchema.optional());

const envSchema = z.object({
  DISCORD_TOKEN: z.string().trim().min(1, 'DISCORD_TOKEN is required'),
  CLIENT_ID: snowflakeSchema,
  DEV_GUILD_ID: optionalSnowflake,
  BOT_OWNER_ID: optionalSnowflake,
  BOT_PREFIX: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1).max(5).default(DEFAULTS.BOT_PREFIX),
  ),

  NODE_ENV: z.preprocess(
    emptyToUndefined,
    z.enum(['development', 'test', 'production']).default(DEFAULTS.NODE_ENV),
  ),
  LOG_LEVEL: z.preprocess(
    emptyToUndefined,
    z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default(DEFAULTS.LOG_LEVEL),
  ),
  DATABASE_PATH: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1).default(DEFAULTS.DATABASE_PATH),
  ),
  DEFAULT_VOLUME: z.preprocess(
    emptyToUndefined,
    z.coerce
      .number()
      .int()
      .min(DEFAULTS.MIN_VOLUME)
      .max(DEFAULTS.MAX_VOLUME)
      .default(DEFAULTS.DEFAULT_VOLUME),
  ),
  MAX_QUEUE_SIZE: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(10000).default(DEFAULTS.MAX_QUEUE_SIZE),
  ),
  IDLE_DISCONNECT_MINUTES: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(1440).default(DEFAULTS.IDLE_DISCONNECT_MINUTES),
  ),
});

/**
 * Formats Zod validation issues without exposing raw input values (secrets).
 * @param {import('zod').ZodError} error
 * @returns {string}
 */
function formatSafeValidationError(error) {
  const details = error.issues.map((issue) => {
    const key = issue.path.length > 0 ? issue.path.join('.') : 'env';
    return `- ${key}: ${issue.message}`;
  });
  return `Environment validation failed:\n${details.join('\n')}`;
}

/**
 * Parses and validates an environment object without touching disk.
 * @param {Record<string, string | undefined>} rawEnv
 */
export function parseEnv(rawEnv) {
  const result = envSchema.safeParse(rawEnv);
  if (!result.success) {
    throw new Error(formatSafeValidationError(result.error));
  }
  return Object.freeze(result.data);
}

/**
 * Loads .env (if present) and validates process.env.
 * @param {{ envPath?: string, rawEnv?: Record<string, string | undefined> }} [options]
 */
export function loadEnv(options = {}) {
  if (!options.rawEnv) {
    dotenv.config({
      path: options.envPath,
      quiet: true,
    });
  }
  return parseEnv(options.rawEnv ?? process.env);
}

/**
 * Returns non-fatal operational/security warnings for validated env settings.
 * @param {Readonly<Record<string, unknown>>} env
 * @returns {string[]}
 */
export function getEnvWarnings(env) {
  const warnings = [];
  if (!env.BOT_OWNER_ID) {
    warnings.push(
      'BOT_OWNER_ID is not set in .env; owner-only commands (,stats, ,np management) are disabled until configured.',
    );
  }
  return warnings;
}
