import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkNodeVersion,
  checkSqliteDatabase,
  probeNodeLink,
  runHealthCheck,
} from '../../scripts/health-check.js';

describe('Phase 10 deployment health-check', () => {
  it('validates Node.js minimum semver accurately', () => {
    assert.equal(checkNodeVersion('24.16.0').ok, true);
    assert.equal(checkNodeVersion('22.22.2').ok, true);
    assert.equal(checkNodeVersion('22.22.1').ok, false);
    assert.equal(checkNodeVersion('20.18.0').ok, false);
  });

  it('checks in-memory SQLite state safely', () => {
    const res = checkSqliteDatabase(':memory:');
    assert.equal(res.ok, true);
    assert.equal(res.migrated, false);
  });

  it('probes NodeLink without leaking authorization credentials', async () => {
    const secret = 'SUPER_SECRET_NODELINK_PASSWORD';

    const okResult = await probeNodeLink({
      host: '127.0.0.1',
      port: 3000,
      password: secret,
      fetchImpl: async (_url, init) => {
        assert.equal(init.headers.Authorization, secret);
        return {
          ok: true,
          status: 200,
          json: async () => ({
            version: { semver: '3.10.0' },
            isNodelink: true,
            sourceManagers: ['youtube', 'soundcloud'],
          }),
        };
      },
    });
    assert.equal(okResult.ok, true);
    assert.equal(okResult.version, '3.10.0');
    assert.equal(JSON.stringify(okResult).includes(secret), false);

    const authFail = await probeNodeLink({
      host: '127.0.0.1',
      port: 3000,
      password: secret,
      fetchImpl: async () => ({ ok: false, status: 401 }),
    });
    assert.equal(authFail.ok, false);
    assert.equal(authFail.authenticated, false);
    assert.equal(JSON.stringify(authFail).includes(secret), false);

    const netFail = await probeNodeLink({
      host: '127.0.0.1',
      port: 3000,
      password: secret,
      fetchImpl: async () => {
        throw new Error('ECONNREFUSED');
      },
    });
    assert.equal(netFail.ok, false);
    assert.equal(netFail.reachable, false);
  });

  it('runs end-to-end health preflight cleanly with --skip-nodelink equivalent', async () => {
    const result = await runHealthCheck({
      skipNodeLink: true,
      envSource: {
        DISCORD_TOKEN: 'TEST_DISCORD_TOKEN',
        CLIENT_ID: '123456789012345678',
        NODELINK_PASSWORD: 'TEST_NL_PASSWORD',
        DATABASE_PATH: ':memory:',
      },
    });
    assert.equal(result.ok, true);
    assert.equal(result.nodeLink.skipped, true);
    assert.equal(JSON.stringify(result).includes('TEST_DISCORD_TOKEN'), false);
    assert.equal(JSON.stringify(result).includes('TEST_NL_PASSWORD'), false);
  });
});
