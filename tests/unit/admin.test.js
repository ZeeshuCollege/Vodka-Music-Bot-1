import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Collection, PermissionsBitField } from 'discord.js';
import { PassThrough } from 'node:stream';
import { SqliteConnection } from '../../src/database/connection.js';
import { runMigrations } from '../../src/database/migrate.js';
import { GuildSettingsRepository } from '../../src/database/repositories/guildSettingsRepository.js';
import { SettingsService } from '../../src/services/settingsService.js';
import {
  hasDjPermission,
  requireBotOwner,
  requireDjPermission,
} from '../../src/permissions/requireDj.js';
import { PlayerService } from '../../src/services/playerService.js';
import { PlaybackService } from '../../src/services/playbackService.js';
import { QueueService } from '../../src/services/queueService.js';
import { loadCommands } from '../../src/commands/index.js';
import { createCommandRouter } from '../../src/bot/commandRouter.js';
import { handleNowPlayingControl } from '../../src/interactions/buttons/playerControls.js';
import { handleEnqueuedControl } from '../../src/interactions/buttons/enqueuedControls.js';
import { NP_CUSTOM_ID } from '../../src/ui/components/nowPlayingView.js';
import { ENQUEUED_CUSTOM_ID } from '../../src/ui/components/enqueuedCard.js';
import { createLogger } from '../../src/utils/logger.js';

function createTempDb() {
  const conn = new SqliteConnection(':memory:');
  runMigrations(conn);
  const guildSettingsRepo = new GuildSettingsRepository(conn);
  const settingsService = new SettingsService({
    guildSettingsRepo,
    defaults: { defaultVolume: 50, maxQueueSize: 100, idleDisconnectMinutes: 5 },
  });
  return { conn, guildSettingsRepo, settingsService };
}

function makeMemberSource({
  userId = '111111111111111111',
  guildId = '222222222222222222',
  roleIds = [],
  permissions = [],
  voiceChannelId = '333333333333333333',
} = {}) {
  const roleCache = new Map(roleIds.map((id) => [id, { id, name: 'FakeOrReal' }]));
  return {
    guildId,
    channelId: '444444444444444444',
    author: { bot: false, id: userId, tag: `user#${userId.slice(-4)}`, username: 'tester' },
    guild: {
      members: {
        me: {
          voice: { channelId: voiceChannelId },
          permissionsIn: () =>
            new PermissionsBitField([
              PermissionsBitField.Flags.ViewChannel,
              PermissionsBitField.Flags.Connect,
              PermissionsBitField.Flags.Speak,
            ]),
        },
      },
      roles: {
        cache: new Collection([
          ['555555555555555555', { id: '555555555555555555', name: 'DJ' }],
          ['666666666666666666', { id: '666666666666666666', name: 'Mod' }],
        ]),
      },
      channels: {
        cache: new Collection([
          ['777777777777777777', { id: '777777777777777777', isTextBased: () => true }],
          ['888888888888888888', { id: '888888888888888888', isTextBased: () => false }],
        ]),
      },
    },
    member: {
      permissions: new PermissionsBitField(permissions),
      roles: { cache: roleCache },
      voice: {
        channel: {
          id: voiceChannelId,
          permissionsFor: () =>
            new PermissionsBitField([
              PermissionsBitField.Flags.ViewChannel,
              PermissionsBitField.Flags.Connect,
              PermissionsBitField.Flags.Speak,
            ]),
        },
      },
    },
  };
}

describe('Phase 9 settings service, DJ permissions, and admin commands', () => {
  it('manages per-guild defaults, DJ roles, bounds, and resets in SQLite', () => {
    const { conn, settingsService } = createTempDb();
    try {
      const guildId = '222222222222222222';
      const initial = settingsService.getSettings(guildId);
      assert.equal(initial.defaultVolume, 50);
      assert.equal(initial.maxQueueSize, 100);
      assert.equal(initial.idleDisconnectMinutes, 5);
      assert.deepEqual(initial.djRoleIds, []);

      const firstAdd = settingsService.addDjRole(guildId, '555555555555555555');
      assert.equal(firstAdd.added, true);
      assert.deepEqual(firstAdd.settings.djRoleIds, ['555555555555555555']);

      const dupAdd = settingsService.addDjRole(guildId, '555555555555555555');
      assert.equal(dupAdd.added, false);

      assert.throws(() => settingsService.addDjRole(guildId, 'DJ'), { code: 'INVALID_ROLE_ID' });
      assert.throws(() => settingsService.setDefaultVolume(guildId, 150), {
        code: 'INVALID_VOLUME',
      });
      assert.throws(() => settingsService.setQueueLimit(guildId, 0), {
        code: 'INVALID_QUEUE_LIMIT',
      });
      assert.throws(() => settingsService.setIdleTimeout(guildId, 5000), {
        code: 'INVALID_IDLE_TIMEOUT',
      });

      settingsService.setDefaultVolume(guildId, 75);
      settingsService.setQueueLimit(guildId, 20);
      settingsService.setIdleTimeout(guildId, 12);
      settingsService.setRequestChannel(guildId, '777777777777777777');
      settingsService.setAutoplayDefault(guildId, true);
      settingsService.setRequesterCanControl(guildId, false);
      settingsService.setDjOnly(guildId, true);

      const updated = settingsService.getSettings(guildId);
      assert.equal(updated.defaultVolume, 75);
      assert.equal(updated.maxQueueSize, 20);
      assert.equal(updated.idleDisconnectMinutes, 12);
      assert.equal(updated.requestChannelId, '777777777777777777');
      assert.equal(updated.autoplayDefault, true);
      assert.equal(updated.requesterCanControl, false);
      assert.equal(updated.featureToggles.djOnly, true);

      const removed = settingsService.removeDjRole(guildId, '555555555555555555');
      assert.equal(removed.removed, true);
      assert.deepEqual(removed.settings.djRoleIds, []);

      const reset = settingsService.resetSettings(guildId);
      assert.equal(reset.defaultVolume, 50);
      assert.equal(reset.maxQueueSize, 100);
      assert.equal(reset.requestChannelId, null);
      assert.equal(reset.autoplayDefault, false);
      assert.equal(reset.requesterCanControl, true);
    } finally {
      conn.close();
    }
  });

  it('enforces DJ role IDs, requester-own-track overrides, ManageGuild, and Bot Owner', () => {
    const ownerId = '999999999999999999';
    const djRoleId = '555555555555555555';

    const regularUser = makeMemberSource({ userId: '111111111111111111', roleIds: [] });
    const fakeRoleNameUser = makeMemberSource({
      userId: '111111111111111112',
      roleIds: ['123456789012345670'], // even if role were named "DJ", ID does not match
    });
    const djUser = makeMemberSource({ userId: '111111111111111113', roleIds: [djRoleId] });
    const adminUser = makeMemberSource({
      userId: '111111111111111114',
      permissions: [PermissionsBitField.Flags.ManageGuild],
    });
    const ownerUser = makeMemberSource({ userId: ownerId });

    const openSettings = {
      djRoleIds: [],
      requesterCanControl: true,
      featureToggles: { djOnly: false },
    };
    assert.equal(requireDjPermission(regularUser, openSettings, { botOwnerId: ownerId }), true);

    const djSettings = {
      djRoleIds: [djRoleId],
      requesterCanControl: true,
      featureToggles: { djOnly: false },
    };

    assert.equal(hasDjPermission(fakeRoleNameUser, djSettings, ownerId), false);
    assert.throws(
      () => requireDjPermission(regularUser, djSettings, { botOwnerId: ownerId }),
      { code: 'MISSING_DJ_ROLE' },
    );

    // Requester can control their own track when requesterCanControl is true
    assert.equal(
      requireDjPermission(regularUser, djSettings, {
        botOwnerId: ownerId,
        targetTrack: { requester: { id: '111111111111111111' } },
      }),
      true,
    );
    // Blocked on another user's track
    assert.throws(
      () =>
        requireDjPermission(regularUser, djSettings, {
          botOwnerId: ownerId,
          targetTrack: { requester: { id: '777777777777777770' } },
        }),
      { code: 'MISSING_DJ_ROLE' },
    );
    // Blocked on own track if requesterCanControl is disabled
    assert.throws(
      () =>
        requireDjPermission(
          regularUser,
          { ...djSettings, requesterCanControl: false },
          {
            botOwnerId: ownerId,
            targetTrack: { requester: { id: '111111111111111111' } },
          },
        ),
      { code: 'MISSING_DJ_ROLE' },
    );

    assert.equal(requireDjPermission(djUser, djSettings, { botOwnerId: ownerId }), true);
    assert.equal(requireDjPermission(adminUser, djSettings, { botOwnerId: ownerId }), true);
    assert.equal(requireDjPermission(ownerUser, djSettings, { botOwnerId: ownerId }), true);

    assert.throws(() => requireBotOwner(adminUser, ownerId), { code: 'OWNER_ONLY' });
    assert.equal(requireBotOwner(ownerUser, ownerId), true);
  });

  it('applies per-guild defaults, queue limit, and DJ permissions in services', async () => {
    const { conn, guildSettingsRepo, settingsService } = createTempDb();
    try {
      const guildId = '222222222222222222';
      settingsService.addDjRole(guildId, '555555555555555555');
      settingsService.setDefaultVolume(guildId, 68);
      settingsService.setQueueLimit(guildId, 2);
      settingsService.setRequestChannel(guildId, '777777777777777777');
      settingsService.setAutoplayDefault(guildId, true);

      let autoPlayValue = false;
      let createdOpts = null;
      const fakeQueue = {
        tracks: [],
        get size() {
          return this.tracks.length;
        },
        add(items) {
          this.tracks.push(...items);
        },
        get(i) {
          return this.tracks[i];
        },
        remove(i) {
          return this.tracks.splice(i, 1)[0] ?? null;
        },
      };
      let playerRef = null;
      const fakePlayer = {
        guildId,
        voiceChannelId: '333333333333333333',
        playing: true,
        paused: false,
        current: { title: 'Current', requester: { id: '111111111111111111' } },
        queue: fakeQueue,
        setAutoPlay(val) {
          autoPlayValue = val;
        },
        async skip() {},
        shuffle() {},
      };

      const fakeAdapter = {
        requireReadyNode: () => ({ identifier: 'node-1' }),
        getPlayer: () => playerRef,
        getOrCreatePlayer: async (opts) => {
          createdOpts = opts;
          playerRef = fakePlayer;
          return fakePlayer;
        },
      };

      const playerService = new PlayerService({
        audioAdapter: fakeAdapter,
        guildSettingsRepo,
        settingsService,
      });
      const playbackService = new PlaybackService({
        audioAdapter: fakeAdapter,
        playerService,
        settingsService,
        botOwnerId: '999999999999999999',
        maxQueueSize: 100,
      });
      const queueService = new QueueService({
        audioAdapter: fakeAdapter,
        playerService,
        settingsService,
        botOwnerId: '999999999999999999',
      });

      const requesterMsg = makeMemberSource({ userId: '111111111111111111', roleIds: [] });
      await playerService.ensurePlayerForMember(requesterMsg);

      assert.equal(createdOpts.volume, 68);
      assert.equal(createdOpts.textChannelId, '777777777777777777');
      assert.equal(autoPlayValue, true);

      // Per-guild queue limit = 2
      const outcome = await playbackService.enqueueTracks(fakePlayer, [
        { title: 'T1' },
        { title: 'T2' },
        { title: 'T3' },
      ]);
      assert.equal(outcome.addedCount, 2);
      assert.equal(outcome.truncatedCount, 1);

      // Requester can skip own current track, but non-DJ cannot shuffle whole queue
      await playbackService.skip(requesterMsg);
      await assert.rejects(() => queueService.shuffle(requesterMsg), { code: 'MISSING_DJ_ROLE' });
    } finally {
      conn.close();
    }
  });

  it('executes ,settings and owner-only ,stats via commandRouter without leaking secrets', async () => {
    const { conn, settingsService } = createTempDb();
    try {
      const client = {
        commands: new Collection(),
        aliases: new Collection(),
        ws: { ping: 28 },
        guilds: { cache: new Collection([['222222222222222222', {}]]) },
      };
      await loadCommands(client);

      assert.equal(client.commands.has('settings'), true);
      assert.equal(client.commands.has('stats'), true);
      assert.equal(client.aliases.get('config'), 'settings');
      assert.equal(client.aliases.get('diagnostics'), 'stats');

      const logger = createLogger({ level: 'silent', destination: new PassThrough() });
      const tfsCalls = [];
      const secretEnv = {
        BOT_PREFIX: ',',
        BOT_OWNER_ID: '999999999999999999',
        DISCORD_TOKEN: 'SUPER_SECRET_DISCORD_TOKEN_VALUE',
        NODELINK_PASSWORD: 'SUPER_SECRET_NODELINK_PASSWORD',
      };

      const router = createCommandRouter({
        env: secretEnv,
        logger,
        settingsService,
        playerService: {
          setTwentyFourSeven: (guildId, enabled, opts) => {
            tfsCalls.push({ guildId, enabled, opts });
          },
        },
        audioAdapter: {
          manager: { players: new Collection([['222222222222222222', {}]]) },
          getStatusSnapshot: () => ({
            initialized: true,
            ready: true,
            readyCount: 1,
            totalCount: 1,
            nodes: [
              {
                identifier: 'vodka-main',
                state: 'CONNECTED',
                connected: true,
                stats: { playingPlayers: 1, cpuSystemLoadPct: 3.5, memoryUsedMb: 42 },
              },
            ],
          }),
        },
        getDatabaseStatus: () => ({ connected: true, appliedMigrations: 1 }),
        startedAt: Date.now() - 65_000,
      });

      const sendAndCapture = async (content, sourceOverrides = {}) => {
        const replies = [];
        const base = makeMemberSource(sourceOverrides);
        await router({
          ...base,
          content,
          client,
          channel: { isSendable: () => true },
          inGuild: () => true,
          reply: async (payload) => {
            replies.push(payload);
            return {};
          },
        });
        return replies;
      };

      // Non-admin blocked from ,settings
      const nonAdminReply = await sendAndCapture(',settings view', {
        userId: '111111111111111111',
        permissions: [],
      });
      const nonAdminText =
        typeof nonAdminReply[0] === 'string' ? nonAdminReply[0] : nonAdminReply[0]?.content ?? '';
      assert.match(nonAdminText, /Manage Server/);

      // Admin configures settings
      const djReply = await sendAndCapture(',settings dj-role add <@&555555555555555555>', {
        permissions: [PermissionsBitField.Flags.ManageGuild],
      });
      assert.match(djReply[0].content, /555555555555555555/);

      await sendAndCapture(',settings default-volume 80', {
        permissions: [PermissionsBitField.Flags.ManageGuild],
      });
      await sendAndCapture(',settings queue-limit 35', {
        permissions: [PermissionsBitField.Flags.ManageGuild],
      });
      await sendAndCapture(',settings request-channel <#777777777777777777>', {
        permissions: [PermissionsBitField.Flags.ManageGuild],
      });
      await sendAndCapture(',settings permissions dj-only on', {
        permissions: [PermissionsBitField.Flags.ManageGuild],
      });

      const current = settingsService.getSettings('222222222222222222');
      assert.deepEqual(current.djRoleIds, ['555555555555555555']);
      assert.equal(current.defaultVolume, 80);
      assert.equal(current.maxQueueSize, 35);
      assert.equal(current.requestChannelId, '777777777777777777');
      assert.equal(current.featureToggles.djOnly, true);

      // Reset clears settings and disables 24/7 runtime cache without re-inserting row
      await sendAndCapture(',settings reset', {
        permissions: [PermissionsBitField.Flags.ManageGuild],
      });
      assert.equal(tfsCalls.length, 1);
      assert.equal(tfsCalls[0].enabled, false);
      assert.deepEqual(tfsCalls[0].opts, { persist: false });

      // Non-owner blocked from ,stats even with Administrator
      const nonOwnerStats = await sendAndCapture(',stats', {
        userId: '111111111111111114',
        permissions: [PermissionsBitField.Flags.Administrator],
      });
      const nonOwnerText =
        typeof nonOwnerStats[0] === 'string' ? nonOwnerStats[0] : nonOwnerStats[0]?.content ?? '';
      assert.match(nonOwnerText, /bot owner/i);

      // Bot owner gets diagnostics embed with zero secrets
      const ownerStats = await sendAndCapture(',stats', {
        userId: '999999999999999999',
        permissions: [],
      });
      const statsJson = JSON.stringify(ownerStats[0].embeds[0].toJSON());
      assert.match(statsJson, /Owner Diagnostics/);
      assert.match(statsJson, /Connected \(1 migrations\)/);
      assert.equal(statsJson.includes(secretEnv.DISCORD_TOKEN), false);
      assert.equal(statsJson.includes(secretEnv.NODELINK_PASSWORD), false);
    } finally {
      conn.close();
    }
  });

  it('enforces DJ permissions on Now Playing and Track Enqueued component buttons', async () => {
    const { conn, settingsService } = createTempDb();
    try {
      const guildId = '222222222222222222';
      settingsService.addDjRole(guildId, '555555555555555555');
      const logger = createLogger({ level: 'silent', destination: new PassThrough() });

      const currentTrack = {
        title: 'Owner Song',
        duration: 180000,
        isStream: false,
        requester: { id: '111111111111111111' },
      };
      const queuedTrack = {
        title: 'Other Song',
        duration: 120000,
        isStream: false,
        requester: { id: '777777777777777770' },
        userData: { queueItemId: 'item123' },
      };

      let pausedState = false;
      const fakePlayer = {
        guildId,
        voiceChannelId: '333333333333333333',
        current: currentTrack,
        get paused() {
          return pausedState;
        },
        queue: {
          tracks: [queuedTrack, { title: 'Extra' }],
          get size() {
            return this.tracks.length;
          },
          remove(idx) {
            return this.tracks.splice(idx, 1)[0] ?? null;
          },
        },
        async pause() {
          pausedState = true;
        },
        async resume() {
          pausedState = false;
        },
        shuffle() {},
      };

      const fakeAdapter = { getPlayer: () => fakePlayer };
      const fakePlayerService = {
        withGuildLock: async (_gid, fn) => fn(),
        requireActivePlayerForMember: () => fakePlayer,
      };
      const fakeNowPlayingController = { sendOrUpdate: async () => {} };

      const makeButtonInteraction = (customId, { userId, roleIds = [] }) => {
        const src = makeMemberSource({ userId, roleIds, guildId });
        return {
          customId,
          guildId,
          user: { id: userId },
          member: src.member,
          guild: src.guild,
          isButton: () => true,
          isStringSelectMenu: () => false,
          deferred: false,
          replied: false,
          async deferUpdate() {
            this.deferred = true;
          },
          async update() {
            this.replied = true;
          },
        };
      };

      // Non-DJ non-requester blocked from Shuffle button
      await assert.rejects(
        () =>
          handleNowPlayingControl(
            makeButtonInteraction(`${NP_CUSTOM_ID.SHUFFLE}${guildId}`, {
              userId: '111111111111111111',
            }),
            {
              audioAdapter: fakeAdapter,
              playerService: fakePlayerService,
              nowPlayingController: fakeNowPlayingController,
              personalStore: {},
              settingsService,
              botOwnerId: '999999999999999999',
              logger,
            },
          ),
        { code: 'MISSING_DJ_ROLE' },
      );

      // Requester allowed to pause their own current track
      await handleNowPlayingControl(
        makeButtonInteraction(`${NP_CUSTOM_ID.PAUSE}${guildId}`, {
          userId: '111111111111111111',
        }),
        {
          audioAdapter: fakeAdapter,
          playerService: fakePlayerService,
          nowPlayingController: fakeNowPlayingController,
          personalStore: {},
          settingsService,
          botOwnerId: '999999999999999999',
          logger,
        },
      );
      assert.equal(pausedState, true);

      // Non-DJ non-requester blocked from removing another user's queued track
      await assert.rejects(
        () =>
          handleEnqueuedControl(
            makeButtonInteraction(`${ENQUEUED_CUSTOM_ID.REMOVE}${guildId}:item123`, {
              userId: '111111111111111111',
            }),
            {
              playerService: fakePlayerService,
              nowPlayingController: fakeNowPlayingController,
              settingsService,
              botOwnerId: '999999999999999999',
              logger,
            },
          ),
        { code: 'MISSING_DJ_ROLE' },
      );

      // DJ role user allowed to remove queued track
      await handleEnqueuedControl(
        makeButtonInteraction(`${ENQUEUED_CUSTOM_ID.REMOVE}${guildId}:item123`, {
          userId: '888888888888888881',
          roleIds: ['555555555555555555'],
        }),
        {
          playerService: fakePlayerService,
          nowPlayingController: fakeNowPlayingController,
          settingsService,
          botOwnerId: '999999999999999999',
          logger,
        },
      );
      assert.equal(fakePlayer.queue.tracks.length, 1);
    } finally {
      conn.close();
    }
  });
});
