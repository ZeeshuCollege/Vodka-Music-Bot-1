import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Collection, PermissionsBitField } from 'discord.js';
import { loadCommands } from '../../src/commands/index.js';
import { requireManageGuild } from '../../src/permissions/requireManageGuild.js';
import { PlayerService } from '../../src/services/playerService.js';
import { PlaybackService } from '../../src/services/playbackService.js';
import cmd247 from '../../src/commands/music/247.js';
import { AppError } from '../../src/utils/errors.js';

function createVoiceMessage(overrides = {}) {
  return {
    guildId: '1578012950030188575',
    channelId: '333333333333333333',
    author: { id: '111111111111111111', tag: 'User#0001', username: 'User' },
    member: {
      permissions: new PermissionsBitField([PermissionsBitField.Flags.SendMessages]),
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

describe('Phase 7 advanced playback (autoplay, 24/7, filters)', () => {
  it('loads Phase 7 commands and aliases', async () => {
    const client = { commands: new Collection(), aliases: new Collection() };
    const loaded = await loadCommands(client);

    for (const name of ['autoplay', '247', 'filter']) {
      assert.equal(loaded.includes(name), true, `Missing command ${name}`);
    }
    assert.equal(client.aliases.get('ap'), 'autoplay');
    assert.equal(client.aliases.get('24/7'), '247');
    assert.equal(client.aliases.get('stay'), '247');
    assert.equal(client.aliases.get('fx'), 'filter');
  });

  it('enforces ManageGuild / Administrator / bot owner on privileged actions', () => {
    const normal = createVoiceMessage();
    assert.throws(() => requireManageGuild(normal, '999'), AppError);

    assert.equal(requireManageGuild(normal, '111111111111111111'), true);

    const managerMsg = createVoiceMessage({
      member: {
        permissions: new PermissionsBitField([PermissionsBitField.Flags.ManageGuild]),
      },
    });
    assert.equal(requireManageGuild(managerMsg), true);
  });

  it('toggles 24/7 mode and controls idle disconnect scheduling', async () => {
    const player = { playing: false, paused: false, current: null, voiceChannelId: '222' };
    const audioAdapter = {
      getPlayer: () => player,
      destroyPlayer: async () => true,
    };
    const playerService = new PlayerService({ audioAdapter, idleDisconnectMinutes: 5 });

    // Idle timer schedules when 24/7 is off
    assert.equal(playerService.scheduleIdleDisconnect('g1'), true);
    assert.equal(playerService.idleTimers.has('g1'), true);

    // Enabling 24/7 cancels pending timer and prevents scheduling
    playerService.setTwentyFourSeven('g1', true);
    assert.equal(playerService.isTwentyFourSeven('g1'), true);
    assert.equal(playerService.idleTimers.has('g1'), false);
    assert.equal(playerService.scheduleIdleDisconnect('g1'), false);

    // ,247 command requires ManageGuild
    const replies = [];
    await assert.rejects(
      () =>
        cmd247.execute(createVoiceMessage(), ['on'], {
          playerService,
          env: { IDLE_DISCONNECT_MINUTES: 5 },
          reply: async (r) => replies.push(r),
        }),
      AppError,
    );

    const adminMsg = createVoiceMessage({
      member: {
        permissions: new PermissionsBitField([PermissionsBitField.Flags.ManageGuild]),
      },
    });
    await cmd247.execute(adminMsg, ['off'], {
      playerService,
      env: { IDLE_DISCONNECT_MINUTES: 5 },
      reply: async (r) => replies.push(r),
    });
    assert.equal(playerService.isTwentyFourSeven(adminMsg.guildId), false);
    assert.match(replies[0], /24\/7 mode is now \*\*OFF\*\*/);

    playerService.shutdown();
  });

  it('toggles autoplay and applies/resets filters without stacking', async () => {
    let appliedCalls = 0;
    let clearedBeforeEnable = false;
    const enabledFilters = [];
    const player = {
      guildId: '1578012950030188575',
      voiceChannelId: '222222222222222222',
      autoPlay: false,
      current: { title: 'Test Song' },
      filters: {
        clear() {
          enabledFilters.length = 0;
        },
        enable(name) {
          clearedBeforeEnable = enabledFilters.length === 0;
          enabledFilters.push(name);
        },
        async apply() {
          appliedCalls += 1;
        },
      },
      setAutoPlay(val) {
        this.autoPlay = val;
      },
    };

    const audioAdapter = { getPlayer: () => player };
    const playerService = new PlayerService({ audioAdapter });
    const playbackService = new PlaybackService({ audioAdapter, playerService });
    const msg = createVoiceMessage();

    assert.equal(await playbackService.setAutoplay(msg, 'on'), true);
    assert.equal(player.autoPlay, true);
    assert.equal(await playbackService.setAutoplay(msg), false);
    assert.equal(player.autoPlay, false);
    await assert.rejects(() => playbackService.setAutoplay(msg, 'maybe'), AppError);

    const applied = await playbackService.setFilter(msg, 'nightcore');
    assert.equal(applied.id, 'nightcore');
    assert.equal(clearedBeforeEnable, true);
    assert.deepEqual(enabledFilters, ['nightcore']);

    const reset = await playbackService.setFilter(msg, 'reset');
    assert.equal(reset.id, 'reset');
    assert.deepEqual(enabledFilters, []);
    assert.equal(appliedCalls, 2);

    await assert.rejects(() => playbackService.setFilter(msg, 'nonexistent'), AppError);
  });
});
