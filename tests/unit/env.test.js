import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv } from '../../src/config/env.js';

const VALID_BASE = {
  DISCORD_TOKEN: 'dummy-test-token-value-should-never-leak',
  CLIENT_ID: '1578627336503558276',
  NODELINK_PASSWORD: 'test-nodelink-password',
};

describe('env validation', () => {
  it('parses required fields and applies safe defaults', () => {
    const env = parseEnv(VALID_BASE);

    assert.equal(env.DISCORD_TOKEN, VALID_BASE.DISCORD_TOKEN);
    assert.equal(env.CLIENT_ID, VALID_BASE.CLIENT_ID);
    assert.equal(env.NODELINK_PASSWORD, VALID_BASE.NODELINK_PASSWORD);
    assert.equal(env.BOT_PREFIX, ',');
    assert.equal(env.NODELINK_HOST, '127.0.0.1');
    assert.equal(env.NODELINK_PORT, 3000);
    assert.equal(env.NODELINK_SECURE, false);
    assert.equal(env.DEFAULT_VOLUME, 50);
    assert.equal(env.MAX_QUEUE_SIZE, 100);
    assert.equal(env.IDLE_DISCONNECT_MINUTES, 5);
  });

  it('parses NODELINK_SECURE string booleans accurately', () => {
    assert.equal(parseEnv({ ...VALID_BASE, NODELINK_SECURE: 'false' }).NODELINK_SECURE, false);
    assert.equal(parseEnv({ ...VALID_BASE, NODELINK_SECURE: 'true' }).NODELINK_SECURE, true);
    assert.equal(parseEnv({ ...VALID_BASE, NODELINK_SECURE: '0' }).NODELINK_SECURE, false);
    assert.equal(parseEnv({ ...VALID_BASE, NODELINK_SECURE: '1' }).NODELINK_SECURE, true);
  });

  it('rejects missing DISCORD_TOKEN or NODELINK_PASSWORD', () => {
    assert.throws(
      () =>
        parseEnv({
          CLIENT_ID: VALID_BASE.CLIENT_ID,
          NODELINK_PASSWORD: VALID_BASE.NODELINK_PASSWORD,
        }),
      /DISCORD_TOKEN/,
    );
    assert.throws(
      () =>
        parseEnv({
          DISCORD_TOKEN: VALID_BASE.DISCORD_TOKEN,
          CLIENT_ID: VALID_BASE.CLIENT_ID,
        }),
      /NODELINK_PASSWORD/,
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

  it('rejects invalid snowflake IDs and out-of-range ports', () => {
    assert.throws(
      () => parseEnv({ ...VALID_BASE, DEV_GUILD_ID: 'not-a-snowflake' }),
      /DEV_GUILD_ID/,
    );
    assert.throws(
      () => parseEnv({ ...VALID_BASE, NODELINK_PORT: '70000' }),
      /NODELINK_PORT/,
    );
  });
});
