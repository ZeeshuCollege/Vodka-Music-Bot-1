import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { createLogger } from '../../src/utils/logger.js';

describe('structured logger redaction', () => {
  it('redacts tokens, passwords, and authorization headers', () => {
    const chunks = [];
    const stream = new PassThrough();
    stream.on('data', (chunk) => chunks.push(chunk.toString('utf8')));

    const logger = createLogger({
      level: 'info',
      nodeEnv: 'production',
      destination: stream,
    });

    const fakeToken = 'secret-discord-token-123';
    const fakePassword = 'secret-nodelink-password-456';
    const fakeAuth = 'Bearer secret-bearer-789';

    logger.info(
      {
        token: fakeToken,
        password: fakePassword,
        DISCORD_TOKEN: fakeToken,
        NODELINK_PASSWORD: fakePassword,
        node: { password: fakePassword },
        headers: { authorization: fakeAuth },
        safeField: 'visible-value',
      },
      'Checking redaction',
    );
    logger.flush();

    const output = chunks.join('');
    assert.equal(output.includes(fakeToken), false);
    assert.equal(output.includes(fakePassword), false);
    assert.equal(output.includes(fakeAuth), false);
    assert.match(output, /\[REDACTED\]/);
    assert.match(output, /visible-value/);
  });
});
