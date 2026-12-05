import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Collection, MessageFlags, PermissionsBitField } from 'discord.js';
import { loadCommands } from '../../src/commands/index.js';
import playCommand from '../../src/commands/music/play.js';
import {
  requireBotVoicePermissions,
  requireSameVoiceChannel,
  requireUserVoiceChannel,
} from '../../src/permissions/requireVoiceChannel.js';
import { PlayerService } from '../../src/services/playerService.js';
import { PlaybackService } from '../../src/services/playbackService.js';
import {
  SEARCH_CUSTOM_ID_PREFIX,
  SearchSessionStore,
  handleSearchSelectInteraction,
} from '../../src/interactions/selects/searchSelect.js';
import { AppError } from '../../src/utils/errors.js';
import { PassThrough } from 'node:stream';
import { createLogger } from '../../src/utils/logger.js';

function createFakeTrack(id, overrides = {}) {
  return {
    encoded: `encoded-${id}`,
    title: `Track ${id}`,
    author: `Artist ${id}`,
    duration: 180_000,
    isSeekable: true,
    isStream: false,
    sourceName: 'youtube',
    ...overrides,
  };
}

function createFakePlayer() {
  const tracks = [];
  const player = {
    guildId: '1578012950030188575',
    voiceChannelId: '222222222222222222',
    textChannelId: '333333333333333333',
    volume: 50,
    playing: false,
    paused: false,
    connected: true,
    destroyed: false,
    current: null,
    queue: {
      tracks,
      get size() {
        return tracks.length;
      },
      add(item) {
        if (Array.isArray(item)) tracks.push(...item);
        else tracks.push(item);
      },
      clear() {
        tracks.length = 0;
      },
    },
    setTextChannelId(id) {
      this.textChannelId = id;
    },
    async play() {
      if (!tracks.length) return false;
      this.current = tracks.shift();
      this.playing = true;
      this.paused = false;
      return true;
    },
    async pause() {
      this.paused = true;
    },
    async resume() {
      this.paused = false;
    },
    async skip() {
      if (tracks.length) {
        this.current = tracks.shift();
        this.playing = true;
      } else {
        this.current = null;
        this.playing = false;
      }
      return true;
    },
    async stop() {
      this.current = null;
      this.playing = false;
      this.paused = false;
    },
    setVolume(v) {
      this.volume = v;
    },
    async seek(ms) {
      if (this.current) this.current.position = ms;
    },
  };
  return player;
}

function createFakeMessage(overrides = {}) {
  return {
    guildId: '1578012950030188575',
    channelId: '333333333333333333',
    author: { id: '111111111111111111', tag: 'User#0001', username: 'User' },
    member: {
      voice: {
        channel: {
          id: '222222222222222222',
          name: 'Music',
          permissionsFor: () =>
            new PermissionsBitField([
              PermissionsBitField.Flags.ViewChannel,
              PermissionsBitField.Flags.Connect,
              PermissionsBitField.Flags.Speak,
            ]),
        },
      },
    },
    guild: {
      members: {
        me: {
          voice: { channelId: '222222222222222222' },
        },
      },
    },
    ...overrides,
  };
}

describe('voice permissions, playback service, and search select', () => {
  it('loads all Phase 3 commands cleanly', async () => {
    const client = { commands: new Collection(), aliases: new Collection() };
    const loaded = await loadCommands(client);

    for (const cmd of [
      'ping',
      'help',
      'audio',
      'play',
      'search',
      'pause',
      'resume',
      'skip',
      'stop',
      'leave',
      'volume',
      'seek',
    ]) {
      assert.equal(loaded.includes(cmd), true, `Expected command ${cmd} to be loaded`);
    }
  });

  it('enforces voice channel presence, permissions, and same-VC rule', () => {
    assert.throws(() => requireUserVoiceChannel({ member: { voice: {} } }), AppError);

    const vc = {
      id: '222',
      name: 'Music VC',
      permissionsFor: () => new PermissionsBitField([PermissionsBitField.Flags.ViewChannel]),
    };
    assert.throws(() => requireBotVoicePermissions(vc, {}), /Connect, Speak/);

    assert.throws(
      () => requireSameVoiceChannel({ id: '222' }, '999'),
      /same voice channel/i,
    );
  });

  it('plays first track, queues playlists in order, and enforces queue limit', async () => {
    const player = createFakePlayer();
    const fakeAdapter = {
      requireReadyNode: () => ({}),
      getPlayer: () => player,
      getOrCreatePlayer: async () => player,
      search: async ({ query }) => {
        if (query.includes('playlist')) {
          return {
            loadType: 'playlist',
            isPlaylist: true,
            playlistInfo: { name: 'Mixtape' },
            tracks: [createFakeTrack(2), createFakeTrack(3), createFakeTrack(4)],
          };
        }
        return {
          loadType: 'search',
          isSearch: true,
          tracks: [createFakeTrack(1)],
        };
      },
      destroyPlayer: async () => true,
    };

    const playerService = new PlayerService({ audioAdapter: fakeAdapter, defaultVolume: 50 });
    const playbackService = new PlaybackService({
      audioAdapter: fakeAdapter,
      playerService,
      maxQueueSize: 2,
    });

    const msg = createFakeMessage();

    // First track starts automatically
    const first = await playbackService.playQuery({ message: msg, query: 'song one' });
    assert.equal(first.kind, 'track');
    assert.equal(first.started, true);
    assert.equal(player.current.title, 'Track 1');

    // Playlist respects maxQueueSize=2 (keeps Track 2, Track 3; truncates Track 4)
    const playlist = await playbackService.playQuery({
      message: msg,
      query: 'https://www.youtube.com/playlist?list=PL123',
    });
    assert.equal(playlist.kind, 'playlist');
    assert.equal(playlist.addedCount, 2);
    assert.equal(playlist.truncatedCount, 1);
    assert.deepEqual(
      player.queue.tracks.map((t) => t.title),
      ['Track 2', 'Track 3'],
    );

    // Next addition fails cleanly with QUEUE_FULL
    await assert.rejects(
      () => playbackService.playQuery({ message: msg, query: 'another song' }),
      /queue is full/i,
    );
  });

  it('handles pause, resume, skip, volume bounds, seek validation, stop, and leave', async () => {
    const player = createFakePlayer();
    let destroyed = false;
    const fakeAdapter = {
      requireReadyNode: () => ({}),
      getPlayer: () => (destroyed ? null : player),
      getOrCreatePlayer: async () => player,
      destroyPlayer: async () => {
        destroyed = true;
        return true;
      },
    };
    const playerService = new PlayerService({ audioAdapter: fakeAdapter });
    const playbackService = new PlaybackService({ audioAdapter: fakeAdapter, playerService });
    const msg = createFakeMessage();

    player.current = createFakeTrack(1, { duration: 120_000, isSeekable: true });
    player.queue.add(createFakeTrack(2));
    player.playing = true;

    await playbackService.pause(msg);
    assert.equal(player.paused, true);
    await assert.rejects(() => playbackService.pause(msg), /already paused/i);

    await playbackService.resume(msg);
    assert.equal(player.paused, false);

    assert.equal(await playbackService.setVolume(msg, '75'), 75);
    assert.equal(player.volume, 75);
    await assert.rejects(() => playbackService.setVolume(msg, '150'), AppError);
    await assert.rejects(() => playbackService.setVolume(msg, '-1'), AppError);

    await playbackService.seek(msg, '1:00');
    assert.equal(player.current.position, 60_000);
    await assert.rejects(() => playbackService.seek(msg, '5:00'), /shorter than the track/i);

    player.current.isStream = true;
    await assert.rejects(() => playbackService.seek(msg, '0:10'), /does not support seeking/i);

    const skipped = await playbackService.skip(msg);
    assert.equal(skipped.title, 'Track 1');
    assert.equal(player.current.title, 'Track 2');

    const stopped = await playbackService.stop(msg);
    assert.equal(stopped.hadTrack, true);
    assert.equal(player.current, null);

    await playbackService.leave(msg);
    assert.equal(destroyed, true);
  });

  it('validates search select menu ownership, expiry, and selection', async () => {
    const player = createFakePlayer();
    const fakeAdapter = {
      requireReadyNode: () => ({}),
      getPlayer: () => player,
      getOrCreatePlayer: async () => player,
    };
    const playerService = new PlayerService({ audioAdapter: fakeAdapter });
    const playbackService = new PlaybackService({ audioAdapter: fakeAdapter, playerService });
    const searchStore = new SearchSessionStore({ ttlMs: 60_000 });
    const logger = createLogger({ level: 'silent', destination: new PassThrough() });

    const trackA = createFakeTrack('A');
    const sessionId = searchStore.create({
      guildId: '1578012950030188575',
      userId: '111111111111111111',
      tracks: [trackA],
    });

    // Wrong user gets ephemeral denial
    const wrongReplies = [];
    await handleSearchSelectInteraction(
      {
        customId: `${SEARCH_CUSTOM_ID_PREFIX}${sessionId}`,
        guildId: '1578012950030188575',
        user: { id: '999999999999999999' },
        values: ['0'],
        reply: async (p) => wrongReplies.push(p),
      },
      { searchStore, playbackService, logger },
    );
    assert.match(wrongReplies[0].content, /Only the person/);

    // Original user queues selected track
    const msg = createFakeMessage();
    let editedReply;
    await handleSearchSelectInteraction(
      {
        customId: `${SEARCH_CUSTOM_ID_PREFIX}${sessionId}`,
        guildId: msg.guildId,
        channelId: msg.channelId,
        guild: msg.guild,
        member: msg.member,
        user: { id: '111111111111111111' },
        values: ['0'],
        deferUpdate: async () => {},
        editReply: async (payload) => {
          editedReply = payload;
        },
      },
      { searchStore, playbackService, logger },
    );

    assert.match(editedReply.content, /Playing \*\*Track A\*\*/);
    assert.equal(searchStore.get(sessionId), null);
  });

  it('does not send a redundant Starting message from ,play when playback starts immediately', async () => {
    const replies = [];
    const msg = createFakeMessage();

    await playCommand.execute(msg, ['Heeriye'], {
      playbackService: {
        playQuery: async () => ({
          kind: 'track',
          started: true,
          positionInQueue: 0,
          track: createFakeTrack('Heeriye'),
        }),
      },
      reply: async (text) => replies.push(text),
    });
    assert.equal(replies.length, 0);

    await playCommand.execute(msg, ['Next'], {
      playbackService: {
        playQuery: async () => ({
          kind: 'track',
          started: false,
          positionInQueue: 2,
          queueItemId: 'abc123',
          track: createFakeTrack('Next'),
        }),
      },
      reply: async (payload) => replies.push(payload),
    });
    assert.equal(replies.length, 1);
    assert.equal(replies[0].flags, MessageFlags.IsComponentsV2);
    assert.equal(replies[0].components.length, 1);
  });
});
