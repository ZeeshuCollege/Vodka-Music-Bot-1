import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatDuration, parseSeekTimeToMs } from '../../src/utils/duration.js';
import { AppError } from '../../src/utils/errors.js';

describe('duration formatting and seek parsing', () => {
  it('formats milliseconds and live streams cleanly', () => {
    assert.equal(formatDuration(0), '0:00');
    assert.equal(formatDuration(90_000), '1:30');
    assert.equal(formatDuration(3_661_000), '1:01:01');
    assert.equal(formatDuration(0, true), 'LIVE');
  });

  it('parses valid seek formats into milliseconds', () => {
    assert.equal(parseSeekTimeToMs('45'), 45_000);
    assert.equal(parseSeekTimeToMs('1:30'), 90_000);
    assert.equal(parseSeekTimeToMs('1:02:03'), 3_723_000);
  });

  it('rejects malformed, negative, or out-of-range seek inputs', () => {
    for (const bad of ['', '  ', '-10', 'abc', '1:65', '1:60:00', '1:2:3:4']) {
      assert.throws(() => parseSeekTimeToMs(bad), AppError);
    }
  });
});
