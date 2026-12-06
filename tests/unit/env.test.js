import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getEnvWarnings, parseEnv } from '../../src/config/env.js';

const VALID_BASE = {
  DISCORD_TOKEN: 'dummy-test-token-value-should-never-leak',
  CLIENT_ID: '1578627336503558276',
};

describe('env validation', () => {
  it('parses required fields and applies safe defaults without external server vars', () => {
    const env = parseEnv(VALID_BASE);

    assert.equal(env.DISCORD_TOKEN, VALID_BASE.DISCORD_TOKEN);
    assert.equal(env.CLIENT_ID, VALID_BASE.CLIENT_ID);
    assert.equal(env.BOT_PREFIX, ',');
    assert.equal(env.DEFAULT_VOLUME, 50);
    assert.equal(env.MAX_QUEUE_SIZE, 100);
    assert.equal(env.IDLE_DISCONNECT_MINUTES, 5);
  });

  it('rejects missing DISCORD_TOKEN or CLIENT_ID', () => {
    assert.throws(
      () => parseEnv({ CLIENT_ID: VALID_BASE.CLIENT_ID }),
      /DISCORD_TOKEN/,
    );
    assert.throws(
      () => parseEnv({ DISCORD_TOKEN: VALID_BASE.DISCORD_TOKEN }),
      /CLIENT_ID/,
    );
  });

  it('rejects invalid fields without leaking DISCORD_TOKEN in error output', () => {
    let caught;
    try {
      parseEnv({
        ...VALID_BASE,
        DEFAULT_VOLUME: '999',
      });
    } catch (error) {
      caught = error;
    }

    assert.ok(caught instanceof Error);
    assert.match(caught.message, /DEFAULT_VOLUME/);
    assert.equal(caught.message.includes(VALID_BASE.DISCORD_TOKEN), false);
  });

  it('rejects invalid snowflake IDs and out-of-range queue limits', () => {
    assert.throws(
      () => parseEnv({ ...VALID_BASE, DEV_GUILD_ID: 'not-a-snowflake' }),
      /DEV_GUILD_ID/,
    );
    assert.throws(
      () => parseEnv({ ...VALID_BASE, BOT_OWNER_ID: 'invalid' }),
      /BOT_OWNER_ID/,
    );
    assert.throws(
      () => parseEnv({ ...VALID_BASE, MAX_QUEUE_SIZE: '0' }),
      /MAX_QUEUE_SIZE/,
    );
  });

  it('warns safely when BOT_OWNER_ID is omitted', () => {
    const withoutOwner = parseEnv(VALID_BASE);
    assert.equal(getEnvWarnings(withoutOwner).length, 1);

    const withOwner = parseEnv({ ...VALID_BASE, BOT_OWNER_ID: '1578627336503558276' });
    assert.equal(getEnvWarnings(withOwner).length, 0);
  });
});
