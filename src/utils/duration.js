import { AppError } from './errors.js';

/**
 * Formats a duration in milliseconds into m:ss, h:mm:ss, or LIVE.
 * @param {number | null | undefined} ms
 * @param {boolean} [isStream]
 * @returns {string}
 */
export function formatDuration(ms, isStream = false) {
  if (isStream) return 'LIVE';
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) {
    return '0:00';
  }

  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    const mm = String(minutes).padStart(2, '0');
    return `${hours}:${mm}:${ss}`;
  }
  return `${minutes}:${ss}`;
}

/**
 * Parses a seek time string (e.g. "90", "1:30", "1:02:03") into milliseconds.
 * Throws a user-friendly AppError if malformed or negative.
 * @param {string} rawInput
 * @returns {number}
 */
export function parseSeekTimeToMs(rawInput) {
  if (typeof rawInput !== 'string') {
    throw new AppError('Provide a valid seek time such as `45`, `1:30`, or `1:05:00`.', {
      code: 'INVALID_SEEK_TIME',
    });
  }

  const input = rawInput.trim();
  if (!input) {
    throw new AppError('Provide a valid seek time such as `45`, `1:30`, or `1:05:00`.', {
      code: 'INVALID_SEEK_TIME',
    });
  }

  // Plain integer seconds (e.g. "90")
  if (/^\d+$/.test(input)) {
    const seconds = Number(input);
    if (!Number.isSafeInteger(seconds) || seconds < 0) {
      throw new AppError('Seek time must be a non-negative number of seconds.', {
        code: 'INVALID_SEEK_TIME',
      });
    }
    return seconds * 1000;
  }

  // Colon-separated mm:ss or hh:mm:ss
  const parts = input.split(':');
  if (parts.length !== 2 && parts.length !== 3) {
    throw new AppError('Invalid seek format. Use seconds (`90`), `mm:ss` (`1:30`), or `hh:mm:ss`.', {
      code: 'INVALID_SEEK_TIME',
    });
  }

  if (parts.some((p) => !/^\d{1,3}$/.test(p))) {
    throw new AppError('Invalid seek format. Use digits with colons, such as `1:30`.', {
      code: 'INVALID_SEEK_TIME',
    });
  }

  const nums = parts.map(Number);
  if (parts.length === 2) {
    const [minutes, seconds] = nums;
    if (seconds >= 60) {
      throw new AppError('Seconds in `mm:ss` format must be between `00` and `59`.', {
        code: 'INVALID_SEEK_TIME',
      });
    }
    return (minutes * 60 + seconds) * 1000;
  }

  const [hours, minutes, seconds] = nums;
  if (minutes >= 60 || seconds >= 60) {
    throw new AppError('Minutes and seconds in `hh:mm:ss` must be between `00` and `59`.', {
      code: 'INVALID_SEEK_TIME',
    });
  }
  return (hours * 3600 + minutes * 60 + seconds) * 1000;
}
