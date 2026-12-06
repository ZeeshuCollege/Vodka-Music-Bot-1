import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { AudioAdapter } from '../../src/audio/audioAdapter.js';
import { LocalManager } from '../../src/audio/localManager.js';
import { FFMPEG_FILTERS } from '../../src/audio/extractors.js';
import { createLogger } from '../../src/utils/logger.js';
import { AppError } from '../../src/utils/errors.js';

function createMockResource() {
  return {
    resource: {
      volume: {
        current: 0.5,
        setVolume(v) {
          this.current = v;
        },
      },
    },
    cleanup() {},
  };
}

describe('single-server audio manager, player, and adapter', () => {
  it('initializes LocalManager and AudioAdapter in single-server mode', async () => {
    const logger = createLogger({ level: 'silent', destination: new PassThrough() });
    const fakeClient = { guilds: { cache: new Map() } };
    const manager = new LocalManager({ client: fakeClient, logger });
    const adapter = new AudioAdapter({ manager, logger });

    assert.equal(adapter.isReady(), true);
    const snap = adapter.getStatusSnapshot();
    assert.equal(snap.mode, 'single-server');
    assert.equal(snap.ffmpegAvailable, true);
    assert.equal(snap.ready, true);
    assert.equal(snap.activePlayers, 0);

    await adapter.shutdown();
    assert.equal(adapter.isReady(), false);
    assert.throws(() => adapter.requireReadyNode(), AppError);
  });

  it('plays tracks, updates volume/filters/loop/back/skip, and shuts down cleanly', async () => {
    const logger = createLogger({ level: 'silent', destination: new PassThrough() });
    const fakeClient = { guilds: { cache: new Map() } };
    const manager = new LocalManager({ client: fakeClient, logger });

    const createdParams = [];
    const player = manager.createPlayer({
      guildId: 'g1',
      voiceChannelId: 'vc1',
      textChannelId: 'tc1',
      volume: 60,
      createResourceFn: async (opts) => {
        createdParams.push(opts);
        return createMockResource();
      },
    });
    // Stub @discordjs/voice AudioPlayer transport for unit isolation
    player.audioPlayer = {
      on() {},
      play() {},
      pause() {
        return true;
      },
      unpause() {
        return true;
      },
      stop() {
        return true;
      },
    };
    player.connected = true;

    const events = [];
    manager.on('trackStart', (_p, track) => events.push(`start:${track.identifier}`));
    manager.on('trackEnd', (_p, track, reason) => events.push(`end:${track.identifier}:${reason}`));
    manager.on('queueEnd', () => events.push('queueEnd'));

    player.queue.add([
      { identifier: 't1', title: 'Track 1', duration: 120_000, isSeekable: true, isStream: false },
      { identifier: 't2', title: 'Track 2', duration: 150_000, isSeekable: true, isStream: false },
    ]);

    assert.equal(await player.play(), true);
    assert.equal(player.current.identifier, 't1');
    assert.equal(player.volume, 60);

    player.setVolume(80);
    assert.equal(player.volume, 80);

    await player.pause();
    assert.equal(player.paused, true);
    await player.resume();
    assert.equal(player.paused, false);

    player.filters.clear();
    player.filters.enable('nightcore');
    await player.filters.apply();
    assert.equal(createdParams.at(-1).filterPreset, 'nightcore');

    await player.skip();
    assert.equal(player.current.identifier, 't2');
    assert.equal(player.previous.length, 1);

    assert.equal(await player.back(), true);
    assert.equal(player.current.identifier, 't1');

    player.setLoop('track');
    assert.equal(player.loop, 'track');

    await player.destroy('Test done');
    assert.equal(player.destroyed, true);
    assert.equal(manager.players.size, 0);
    assert.ok(events.includes('start:t1'));
    assert.ok(events.includes('end:t1:skipped'));
  });

  it('maps supported filter presets cleanly to FFmpeg filter expressions', () => {
    assert.equal(FFMPEG_FILTERS.reset, null);
    assert.equal(typeof FFMPEG_FILTERS.nightcore, 'string');
    assert.equal(typeof FFMPEG_FILTERS['bassboost-medium'], 'string');
    assert.equal(typeof FFMPEG_FILTERS.vaporwave, 'string');
  });
});
