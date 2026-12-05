import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Collection, PermissionsBitField } from 'discord.js';
import { PassThrough } from 'node:stream';
import { loadCommands } from '../../src/commands/index.js';
import { CooldownManager } from '../../src/utils/cooldowns.js';
import { QueueService, parseQueuePosition } from '../../src/services/queueService.js';
import { PlayerService } from '../../src/services/playerService.js';
import {
  QUEUE_CUSTOM_ID,
  buildClearConfirmPayload,
  buildQueueMessagePayload,
  handleQueueControl,
} from '../../src/interactions/buttons/queueControls.js';
import { createCommandRouter } from '../../src/bot/commandRouter.js';
import { createLogger } from '../../src/utils/logger.js';
import { AppError } from '../../src/utils/errors.js';

function createTrack(id, duration = 120_000) {
  return {
    encoded: `enc-${id}`,
    title: `Track ${id}`,
    author: `Artist ${id}`,
    uri: `https://www.youtube.com/watch?v=${id}`,
    duration,
    isStream: false,
    requester: { id: '111111111111111111' },
  };
}

function createFakeQueuePlayer(count = 4) {
  const tracks = Array.from({ length: count }, (_, i) => createTrack(i + 1));
  const previous = [];
  const player = {
    guildId: '1578012950030188575',
    voiceChannelId: '222222222222222222',
    current: createTrack('NOW'),
    previous,
    loop: 'off',
    volume: 50,
    destroyed: false,
    queue: {
      tracks,
      get size() {
        return tracks.length;
      },
      get(idx) {
        return tracks[idx];
      },
      remove(idx) {
        return tracks.splice(idx, 1)[0];
      },
      move(from, to) {
        if (from < 0 || to < 0 || from >= tracks.length || to >= tracks.length) return false;
        const [item] = tracks.splice(from, 1);
        tracks.splice(to, 0, item);
        return true;
      },
      clear() {
        tracks.length = 0;
      },
      jump(idx) {
        if (idx < 0 || idx >= tracks.length) return false;
        tracks.splice(0, idx);
        return true;
      },
    },
    shuffle() {
      tracks.reverse();
    },
    setLoop(mode) {
      this.loop = mode;
    },
    async play() {
      if (!tracks.length) return false;
      this.current = tracks.shift();
      return true;
    },
    async back() {
      if (!previous.length) return false;
      const prev = previous.pop();
      if (this.current) tracks.unshift(this.current);
      this.current = prev;
      return true;
    },
  };
  return player;
}

function createVoiceMessage(overrides = {}) {
  return {
    guildId: '1578012950030188575',
    channelId: '333333333333333333',
    author: { id: '111111111111111111', bot: false },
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
    ...overrides,
  };
}

describe('Phase 4 queue management and cooldowns', () => {
  it('loads all Phase 4 queue commands and aliases', async () => {
    const client = { commands: new Collection(), aliases: new Collection() };
    const loaded = await loadCommands(client);

    for (const cmd of ['queue', 'shuffle', 'loop', 'remove', 'move', 'clear', 'back', 'jump']) {
      assert.equal(loaded.includes(cmd), true, `Missing command ${cmd}`);
    }
    assert.equal(client.aliases.get('q'), 'queue');
    assert.equal(client.aliases.get('previous'), 'back');
    assert.equal(client.aliases.get('prev'), 'back');
    assert.equal(client.aliases.get('rm'), 'remove');
    assert.equal(client.aliases.get('mv'), 'move');
    assert.equal(client.aliases.get('skipto'), 'jump');
  });

  it('enforces per-user and per-guild cooldowns and prunes expired entries', () => {
    let now = 1000;
    const manager = new CooldownManager({ maxEntries: 10, nowFn: () => now });

    // First call passes
    assert.equal(
      manager.consume({ commandName: 'play', guildId: 'g1', userId: 'u1', userMs: 3000, guildMs: 1000 })
        .allowed,
      true,
    );

    // Different user within guild cooldown (1s) is blocked by guild scope
    const guildBlocked = manager.consume({
      commandName: 'play',
      guildId: 'g1',
      userId: 'u2',
      userMs: 3000,
      guildMs: 1000,
    });
    assert.equal(guildBlocked.allowed, false);
    assert.equal(guildBlocked.scope, 'guild');

    // After 1.5s, u2 passes, u1 still blocked by 3s user cooldown
    now += 1500;
    assert.equal(
      manager.consume({ commandName: 'play', guildId: 'g1', userId: 'u2', userMs: 3000, guildMs: 1000 })
        .allowed,
      true,
    );

    now += 1100;
    const userBlocked = manager.consume({
      commandName: 'play',
      guildId: 'g1',
      userId: 'u1',
      userMs: 3000,
      guildMs: 1000,
    });
    assert.equal(userBlocked.allowed, false);
    assert.equal(userBlocked.scope, 'user');

    // After expiration, u1 passes
    now += 1000;
    assert.equal(
      manager.consume({ commandName: 'play', guildId: 'g1', userId: 'u1', userMs: 3000, guildMs: 1000 })
        .allowed,
      true,
    );
  });

  it('rejects spam in commandRouter when cooldown triggers', async () => {
    const client = { commands: new Collection(), aliases: new Collection() };
    let execCount = 0;
    client.commands.set('play', {
      name: 'play',
      cooldown: { userMs: 3000, guildMs: 1000 },
      async execute() {
        execCount += 1;
      },
    });
    const cooldownManager = new CooldownManager({ nowFn: () => 5000 });
    const logger = createLogger({ level: 'silent', destination: new PassThrough() });
    const router = createCommandRouter({ env: { BOT_PREFIX: ',' }, logger, cooldownManager });

    const replies = [];
    const msg = {
      ...createVoiceMessage(),
      content: ',play song',
      client,
      inGuild: () => true,
      reply: async (p) => replies.push(p),
    };

    await router(msg);
    await router(msg);

    assert.equal(execCount, 1);
    assert.equal(replies.length, 1);
    assert.match(replies[0].content, /Slow down/i);
  });

  it('validates 1-based queue positions strictly', () => {
    assert.equal(parseQueuePosition('1', 5), 1);
    assert.equal(parseQueuePosition('5', 5), 5);
    assert.throws(() => parseQueuePosition('0', 5), AppError);
    assert.throws(() => parseQueuePosition('6', 5), AppError);
    assert.throws(() => parseQueuePosition('-1', 5), AppError);
    assert.throws(() => parseQueuePosition('abc', 5), AppError);
    assert.throws(() => parseQueuePosition('1', 0), /no upcoming tracks/i);
  });

  it('paginates queue, shuffles, cycles loop, removes, moves, clears, jumps, and goes back', async () => {
    const player = createFakeQueuePlayer(12);
    player.previous.push(createTrack('OLD'));
    const audioAdapter = { getPlayer: () => player };
    const playerService = new PlayerService({ audioAdapter });
    const queueService = new QueueService({
      audioAdapter,
      playerService,
      pageSize: 5,
      clearConfirmThreshold: 5,
    });
    const msg = createVoiceMessage();

    // Page 2 of 12 items (pageSize 5 -> positions 6..10)
    const page2 = queueService.getQueuePage(msg.guildId, 2);
    assert.equal(page2.page, 2);
    assert.equal(page2.totalPages, 3);
    assert.equal(page2.items[0].position, 6);
    assert.equal(page2.items[4].position, 10);

    // Shuffle keeps player.current untouched
    const originalNow = player.current.title;
    await queueService.shuffle(msg);
    assert.equal(player.current.title, originalNow);

    // Loop cycling & explicit setting
    assert.equal(await queueService.setLoop(msg), 'track');
    assert.equal(await queueService.setLoop(msg), 'queue');
    assert.equal(await queueService.setLoop(msg, 'off'), 'off');
    await assert.rejects(() => queueService.setLoop(msg, 'invalid'), AppError);

    // Move position 1 to position 3
    const firstTitleBefore = player.queue.get(0).title;
    await queueService.move(msg, '1', '3');
    assert.equal(player.queue.get(2).title, firstTitleBefore);

    // Remove position 2
    const removedTitle = player.queue.get(1).title;
    const removedRes = await queueService.remove(msg, '2');
    assert.equal(removedRes.track.title, removedTitle);
    assert.equal(player.queue.size, 11);

    // Jump to position 3 (drops 1..2, plays 3)
    const thirdTitle = player.queue.get(2).title;
    await queueService.jump(msg, '3');
    assert.equal(player.current.title, thirdTitle);
    assert.equal(player.queue.size, 8);

    // Back returns to OLD
    await queueService.back(msg);
    assert.equal(player.current.title, 'Track OLD');

    // Clear confirmation threshold (> 5)
    const check = queueService.checkClearNeedsConfirmation(msg);
    assert.equal(check.needsConfirmation, true);
    const cleared = await queueService.clear(msg);
    assert.equal(cleared, 9);
    assert.equal(player.queue.size, 0);
    assert.equal(player.current.title, 'Track OLD');
  });

  it('handles queue pagination and clear confirmation buttons with owner checks', async () => {
    const logger = createLogger({ level: 'silent', destination: new PassThrough() });
    const player = createFakeQueuePlayer(12);
    const audioAdapter = { getPlayer: () => player };
    const playerService = new PlayerService({ audioAdapter });
    const queueService = new QueueService({ audioAdapter, playerService, pageSize: 5 });

    const snap = queueService.getQueuePage(player.guildId, 1);
    const initial = buildQueueMessagePayload({
      guildId: player.guildId,
      userId: '111111111111111111',
      snapshot: snap,
    });
    assert.equal(initial.components.length, 1);

    // Pagination Next
    const updates = [];
    await handleQueueControl(
      {
        customId: `${QUEUE_CUSTOM_ID.PAGE}${player.guildId}:111111111111111111:2`,
        guildId: player.guildId,
        user: { id: '111111111111111111' },
        update: async (p) => updates.push(p),
      },
      { queueService, logger },
    );
    assert.match(updates[0].embeds[0].data.footer.text, /Page 2\/3/);

    // Clear confirm payload and execution
    const confirmPayload = buildClearConfirmPayload({
      guildId: player.guildId,
      userId: '111111111111111111',
      count: 12,
    });
    assert.equal(confirmPayload.components.length, 1);

    const msg = createVoiceMessage();
    const clearUpdates = [];
    await handleQueueControl(
      {
        customId: `${QUEUE_CUSTOM_ID.CLEAR_CONFIRM}${player.guildId}:111111111111111111`,
        guildId: player.guildId,
        user: { id: '111111111111111111' },
        member: msg.member,
        guild: msg.guild,
        update: async (p) => clearUpdates.push(p),
      },
      { queueService, logger },
    );
    assert.match(clearUpdates[0].content, /Cleared \*\*12\*\*/);
    assert.equal(player.queue.size, 0);
  });
});
