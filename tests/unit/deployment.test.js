import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkAudioSubsystem,
  checkNodeVersion,
  checkSqliteDatabase,
  runHealthCheck,
} from '../../scripts/health-check.js';

describe('Phase 10 single-server deployment health-check', () => {
  it('validates Node.js 20.18+ compatibility accurately', () => {
    assert.equal(checkNodeVersion('24.16.0').ok, true);
    assert.equal(checkNodeVersion('22.22.2').ok, true);
    assert.equal(checkNodeVersion('20.20.2').ok, true);
    assert.equal(checkNodeVersion('20.18.0').ok, true);
    assert.equal(checkNodeVersion('20.17.9').ok, false);
    assert.equal(checkNodeVersion('18.20.0').ok, false);
  });

  it('checks in-memory SQLite state cleanly', () => {
    const res = checkSqliteDatabase(':memory:');
    assert.equal(res.ok, true);
    assert.equal(res.migrated, false);
    assert.ok(['node:sqlite', 'sql.js'].includes(res.driver));
  });

  it('verifies bundled FFmpeg, @discordjs/voice, and DAVE protocol support', async () => {
    const audio = await checkAudioSubsystem();
    assert.equal(audio.ok, true);
    assert.equal(audio.mode, 'single-server');
    assert.equal(audio.ffmpegAvailable, true);
    assert.equal(audio.voiceLoaded, true);
    assert.equal(audio.daveLoaded, true);
  });

  it('runs end-to-end single-server health preflight without leaking secrets', async () => {
    const result = await runHealthCheck({
      envSource: {
        DISCORD_TOKEN: 'TEST_DISCORD_TOKEN',
        CLIENT_ID: '123456789012345678',
        DATABASE_PATH: ':memory:',
      },
    });
    assert.equal(result.ok, true);
    assert.equal(result.audio.mode, 'single-server');
    assert.equal(JSON.stringify(result).includes('TEST_DISCORD_TOKEN'), false);
  });
});
