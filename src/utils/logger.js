import pino from 'pino';

export const REDACTED_PATHS = Object.freeze([
  'token',
  'password',
  'secret',
  'cookie',
  'cookies',
  'authorization',
  'Authorization',
  'DISCORD_TOKEN',
  'NODELINK_PASSWORD',
  '*.token',
  '*.password',
  '*.secret',
  '*.cookie',
  '*.cookies',
  '*.authorization',
  '*.Authorization',
  'headers.authorization',
  'headers.Authorization',
  'req.headers.authorization',
  'req.headers.Authorization',
]);

/**
 * Creates a structured Pino logger with secret redaction enabled.
 * @param {{
 *   level?: string,
 *   nodeEnv?: string,
 *   destination?: import('pino').DestinationStream
 * }} [options]
 */
export function createLogger(options = {}) {
  const { level = 'info', nodeEnv = 'development', destination } = options;

  const baseConfig = {
    level,
    base: { service: 'vodka-music-1' },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: [...REDACTED_PATHS],
      censor: '[REDACTED]',
    },
  };

  if (destination) {
    return pino(baseConfig, destination);
  }

  if (nodeEnv === 'development') {
    return pino({
      ...baseConfig,
      transport: {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:yyyy-mm-dd HH:MM:ss',
          ignore: 'pid,hostname,service',
        },
      },
    });
  }

  return pino(baseConfig);
}
