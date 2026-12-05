import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MessageFlags, PermissionsBitField } from 'discord.js';
import { PassThrough } from 'node:stream';
import { renderNowPlayingBanner } from '../../src/ui/cards/nowPlayingCard.js';
import { NP_CUSTOM_ID, buildNowPlayingMessage } from '../../src/ui/components/nowPlayingView.js';
import { ENQUEUED_CUSTOM_ID, buildTrackEnqueuedMessage } from '../../src/ui/components/enqueuedCard.js';
import { PersonalStore } from '../../src/database/personalStore.js';
import { handleNowPlayingControl } from '../../src/interactions/buttons/playerControls.js';
import { handleEnqueuedControl } from '../../src/interactions/buttons/enqueuedControls.js';
import { PlayerService } from '../../src/services/playerService.js';
import { NowPlayingController } from '../../src/ui/nowPlayingController.js';
import { createLogger } from '../../src/utils/logger.js';

function createSampleTrack(id = '1', overrides = {}) {
  return {
    identifier: `yt-${id}`,
    encoded: `enc-${id}`,
    title: `Song Title ${id}`,
    author: `Artist ${id}`,
    uri: `https://www.youtube.com/watch?v=test${id}`,
    thumbnail: null,
    sourceName: 'youtube',
    duration: 215_000,
    position: 45_000,
    isStream: false,
    requester: { id: '111111111111111111', username: 'Expo' },
    userData: { queueItemId: `q-${id}` },
    ...overrides,
  };
}

function createFakeVoiceInteraction(customId, overrides = {}) {
  const replies = [];
  const updates = [];
  return {
    interaction: {
      customId,
      guildId: '1578012950030188575',
      channelId: '333333333333333333',
      user: { id: '111111111111111111', username: 'Expo' },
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
      guild: { members: { me: { voice: { channelId: '222222222222222222' } } } },
      deferred: false,
      replied: false,
      isStringSelectMenu: () => false,
      isButton: () => true,
      deferUpdate: async () => {},
      reply: async (p) => replies.push(p),
      followUp: async (p) => replies.push(p),
      update: async (p) => updates.push(p),
      ...overrides,
    },
    replies,
    updates,
  };
}

describe('Now Playing & Track Enqueued cards and controls', () => {
  it('renders a valid PNG banner buffer for normal and live tracks', async () => {
    const normalPng = await renderNowPlayingBanner({
      title: 'Heeriye (Official Video)',
      author: 'Jasleen Royal',
      sourceName: 'youtube',
      requesterName: 'Expo',
      thumbnail: null,
      positionMs: 30_000,
      durationMs: 199_000,
      isStream: false,
    });
    assert.equal(Buffer.isBuffer(normalPng), true);
    // PNG magic bytes 89 50 4E 47
    assert.deepEqual([...normalPng.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);

    const livePng = await renderNowPlayingBanner({
      title: 'Lofi Radio',
      author: 'Lofi Girl',
      sourceName: 'youtube',
      requesterName: 'Expo',
      thumbnail: null,
      positionMs: 0,
      durationMs: 0,
      isStream: true,
    });
    assert.deepEqual([...livePng.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  });

  it('builds Components v2 Now Playing and Track Enqueued payloads cleanly', async () => {
    const track = createSampleTrack('1', {
      thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    });
    const npMsg = await buildNowPlayingMessage({
      guildId: '1578012950030188575',
      player: { volume: 100, loop: 'off', paused: false, queue: { size: 0 }, filters: { enabled: [] } },
      track,
      bannerBuffer: Buffer.from([1, 2, 3]),
    });

    assert.equal(npMsg.flags, MessageFlags.IsComponentsV2);
    assert.equal(npMsg.components.length, 1);
    assert.equal(npMsg.files.length, 1);
    assert.equal('content' in npMsg, false);
    assert.equal('embeds' in npMsg, false);

    const enqMsg = buildTrackEnqueuedMessage({
      guildId: '1578012950030188575',
      queueItemId: 'q-1',
      track,
      position: 1,
    });
    assert.equal(enqMsg.flags, MessageFlags.IsComponentsV2);
    assert.equal(enqMsg.components.length, 1);
    const json = enqMsg.components[0].toJSON();
    assert.equal(JSON.stringify(json).includes('Track Enqueued'), true);
    assert.equal(JSON.stringify(json).includes('Play Now'), true);
    assert.equal(JSON.stringify(json).includes('Play Next'), true);
    assert.equal(JSON.stringify(json).includes('Remove'), true);
  });

  it('persists favourites and saved tracks in PersonalStore', () => {
    const store = new PersonalStore(':memory:');
    const track = createSampleTrack('1');

    const firstSave = store.saveTrack('user-1', track);
    assert.equal(firstSave.alreadySaved, false);
    const secondSave = store.saveTrack('user-1', track);
    assert.equal(secondSave.alreadySaved, true);
    assert.equal(store.listSaved('user-1').length, 1);

    const favOn = store.toggleFavourite('user-1', track);
    assert.equal(favOn.favourited, true);
    assert.equal(store.listFavourites('user-1').length, 1);

    const favOff = store.toggleFavourite('user-1', track);
    assert.equal(favOff.favourited, false);
    assert.equal(store.listFavourites('user-1').length, 0);

    store.close();
  });

  it('handles Now Playing buttons, filter select, and stale player checks', async () => {
    const logger = createLogger({ level: 'silent', destination: new PassThrough() });
    const store = new PersonalStore(':memory:');
    let refreshCount = 0;
    const appliedFilters = [];

    const tracks = [createSampleTrack('2'), createSampleTrack('3')];
    const player = {
      guildId: '1578012950030188575',
      voiceChannelId: '222222222222222222',
      current: createSampleTrack('1'),
      previous: [],
      paused: false,
      loop: 'off',
      queue: {
        tracks,
        get size() {
          return tracks.length;
        },
      },
      filters: {
        enabled: [],
        clear() {
          this.enabled = [];
        },
        enable(name) {
          this.enabled = [name];
        },
        async apply() {
          appliedFilters.push([...this.enabled]);
        },
      },
      async pause() {
        this.paused = true;
      },
      async resume() {
        this.paused = false;
      },
      setLoop(val) {
        this.loop = val;
      },
      shuffle() {
        tracks.reverse();
      },
    };

    const audioAdapter = { getPlayer: () => player };
    const playerService = new PlayerService({ audioAdapter });
    const nowPlayingController = {
      sendOrUpdate: async () => {
        refreshCount += 1;
      },
    };

    // Pause toggle
    const pauseRun = createFakeVoiceInteraction(`${NP_CUSTOM_ID.PAUSE}1578012950030188575`);
    await handleNowPlayingControl(pauseRun.interaction, {
      audioAdapter,
      playerService,
      nowPlayingController,
      personalStore: store,
      logger,
    });
    assert.equal(player.paused, true);

    // Loop cycle
    const loopRun = createFakeVoiceInteraction(`${NP_CUSTOM_ID.LOOP}1578012950030188575`, {
      deferred: true,
    });
    await handleNowPlayingControl(loopRun.interaction, {
      audioAdapter,
      playerService,
      nowPlayingController,
      personalStore: store,
      logger,
    });
    assert.equal(player.loop, 'track');

    // Filter select
    const filterRun = createFakeVoiceInteraction(`${NP_CUSTOM_ID.FILTER}1578012950030188575`, {
      isStringSelectMenu: () => true,
      isButton: () => false,
      values: ['nightcore'],
    });
    await handleNowPlayingControl(filterRun.interaction, {
      audioAdapter,
      playerService,
      nowPlayingController,
      personalStore: store,
      logger,
    });
    assert.deepEqual(appliedFilters, [['nightcore']]);

    // Favourite button
    const favRun = createFakeVoiceInteraction(`${NP_CUSTOM_ID.FAV}1578012950030188575`);
    await handleNowPlayingControl(favRun.interaction, {
      audioAdapter,
      playerService,
      nowPlayingController,
      personalStore: store,
      logger,
    });
    assert.match(favRun.replies[0].content, /favourites/);
    assert.equal(refreshCount >= 3, true);

    // Stale player
    const staleRun = createFakeVoiceInteraction(`${NP_CUSTOM_ID.PAUSE}1578012950030188575`);
    await handleNowPlayingControl(staleRun.interaction, {
      audioAdapter: { getPlayer: () => null },
      playerService,
      nowPlayingController,
      personalStore: store,
      logger,
    });
    assert.match(staleRun.replies[0].content, /no longer active/i);

    store.close();
  });

  it('handles Track Enqueued Play Next, Remove, and Play Now buttons', async () => {
    const logger = createLogger({ level: 'silent', destination: new PassThrough() });
    const tracks = [createSampleTrack('A'), createSampleTrack('B'), createSampleTrack('C')];
    let playedTrack = null;
    const player = {
      guildId: '1578012950030188575',
      voiceChannelId: '222222222222222222',
      current: createSampleTrack('NOW'),
      queue: {
        tracks,
        move(from, to) {
          const [item] = tracks.splice(from, 1);
          tracks.splice(to, 0, item);
          return true;
        },
        remove(idx) {
          return tracks.splice(idx, 1)[0];
        },
      },
      async play({ track }) {
        playedTrack = track;
        return true;
      },
    };
    const playerService = new PlayerService({ audioAdapter: { getPlayer: () => player } });
    const nowPlayingController = { sendOrUpdate: async () => {} };

    // Play Next moves C to front
    const nextRun = createFakeVoiceInteraction(
      `${ENQUEUED_CUSTOM_ID.PLAY_NEXT}1578012950030188575:q-C`,
    );
    await handleEnqueuedControl(nextRun.interaction, {
      playerService,
      nowPlayingController,
      logger,
    });
    assert.equal(tracks[0].userData.queueItemId, 'q-C');

    // Remove deletes B
    const removeRun = createFakeVoiceInteraction(
      `${ENQUEUED_CUSTOM_ID.REMOVE}1578012950030188575:q-B`,
    );
    await handleEnqueuedControl(removeRun.interaction, {
      playerService,
      nowPlayingController,
      logger,
    });
    assert.deepEqual(
      tracks.map((t) => t.userData.queueItemId),
      ['q-C', 'q-A'],
    );

    // Play Now plays A immediately
    const nowRun = createFakeVoiceInteraction(
      `${ENQUEUED_CUSTOM_ID.PLAY_NOW}1578012950030188575:q-A`,
    );
    await handleEnqueuedControl(nowRun.interaction, {
      playerService,
      nowPlayingController,
      logger,
    });
    assert.equal(playedTrack.userData.queueItemId, 'q-A');
    assert.deepEqual(
      tracks.map((t) => t.userData.queueItemId),
      ['q-C'],
    );
  });

  it('deletes the previous Now Playing card when a new song starts and edits on same-song updates', async () => {
    const logger = createLogger({ level: 'silent', destination: new PassThrough() });
    const sent = [];
    const deleted = [];
    const edited = [];

    const fakeChannel = {
      isSendable: () => true,
      send: async (payload) => {
        const msgId = `msg-${sent.length + 1}`;
        const msgObj = {
          id: msgId,
          payload,
          edit: async (nextPayload) => {
            edited.push({ msgId, nextPayload });
            return msgObj;
          },
          delete: async () => {
            deleted.push(msgId);
          },
        };
        sent.push(msgObj);
        return msgObj;
      },
    };

    const controller = new NowPlayingController({
      client: { channels: { cache: new Map([['333', fakeChannel]]) } },
      logger,
      progressIntervalMs: 60_000,
      buildMessage: async ({ track }) => ({ content: track.title }),
    });

    const track1 = createSampleTrack('1');
    const track2 = createSampleTrack('2');
    const player = {
      guildId: '1578012950030188575',
      textChannelId: '333',
      playing: true,
      paused: false,
      destroyed: false,
      current: track1,
    };

    // Song 1 starts -> sends msg-1
    await controller.sendOrUpdate(player, track1, { forceNew: true });
    assert.equal(sent.length, 1);
    assert.equal(deleted.length, 0);

    // Same song update -> edits msg-1 in-place
    await controller.sendOrUpdate(player, track1);
    assert.equal(sent.length, 1);
    assert.equal(edited.length, 1);
    assert.equal(deleted.length, 0);

    // Queue ends -> stops timer but keeps msg-1 reference
    controller.stopTimer(player.guildId);

    // Song 2 starts -> deletes msg-1 and sends msg-2
    player.current = track2;
    await controller.sendOrUpdate(player, track2, { forceNew: true });
    assert.deepEqual(deleted, ['msg-1']);
    assert.equal(sent.length, 2);

    controller.shutdown();
  });
});
