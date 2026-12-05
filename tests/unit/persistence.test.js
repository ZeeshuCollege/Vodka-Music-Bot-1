import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Collection, PermissionsBitField } from 'discord.js';
import { SqliteConnection } from '../../src/database/connection.js';
import { runMigrations } from '../../src/database/migrate.js';
import { PersonalRepository } from '../../src/database/repositories/personalRepository.js';
import { PlaylistRepository } from '../../src/database/repositories/playlistRepository.js';
import { GuildSettingsRepository } from '../../src/database/repositories/guildSettingsRepository.js';
import { QueueSnapshotRepository, serializeSafeTrackMetadata } from '../../src/database/repositories/queueSnapshotRepository.js';
import { PlaylistService } from '../../src/services/playlistService.js';
import { RecoveryService } from '../../src/services/recoveryService.js';
import { PlayerService } from '../../src/services/playerService.js';
import { PlaybackService } from '../../src/services/playbackService.js';
import { loadCommands } from '../../src/commands/index.js';
import { parseQuotedArgs } from '../../src/commands/playlist/playlist.js';
import { backupDatabase } from '../../scripts/backup-db.js';
import { restoreDatabase } from '../../scripts/restore-db.js';
import { AppError } from '../../src/utils/errors.js';

function createTrack(id, overrides = {}) {
  return {
    identifier: `id-${id}`,
    encoded: `signed-volatile-blob-${id}`,
    title: `Song ${id}`,
    author: `Artist ${id}`,
    sourceName: 'youtube',
    uri: `https://www.youtube.com/watch?v=${id}`,
    duration: 180_000,
    isStream: false,
    requester: { id: '111111111111111111', username: 'Expo' },
    ...overrides,
  };
}

function createVoiceMessage(userId = '111111111111111111') {
  return {
    guildId: '1578012950030188575',
    channelId: '333333333333333333',
    author: { id: userId, tag: 'User#0001', username: 'User' },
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
  };
}

describe('Phase 8 persistence, playlists, backup/restore, and recovery', () => {
  it('loads Phase 8 commands and parses quoted playlist arguments', async () => {
    const client = { commands: new Collection(), aliases: new Collection() };
    const loaded = await loadCommands(client);

    assert.equal(loaded.includes('playlist'), true);
    assert.equal(loaded.includes('favourites'), true);
    assert.equal(client.aliases.get('pl'), 'playlist');
    assert.equal(client.aliases.get('fav'), 'favourites');

    assert.deepEqual(parseQuotedArgs(['add', '"Road', 'Trip"', 'Heeriye']), [
      'add',
      'Road Trip',
      'Heeriye',
    ]);
  });

  it('applies SQLite migrations idempotently and enforces playlist ownership & limits', async () => {
    const conn = new SqliteConnection(':memory:');
    const first = runMigrations(conn);
    assert.deepEqual(first.applied, ['001_initial', '002_no_prefix']);
    const second = runMigrations(conn);
    assert.deepEqual(second.applied, []);

    const playlistRepo = new PlaylistRepository(conn);
    const tracksQueue = [];
    const fakePlayer = {
      guildId: '1578012950030188575',
      current: null,
      playing: false,
      paused: false,
      queue: {
        tracks: tracksQueue,
        get size() {
          return tracksQueue.length;
        },
        add(items) {
          if (Array.isArray(items)) tracksQueue.push(...items);
          else tracksQueue.push(items);
        },
      },
      async play() {
        if (!tracksQueue.length) return false;
        this.current = tracksQueue.shift();
        this.playing = true;
        return true;
      },
    };
    const audioAdapter = {
      requireReadyNode: () => ({}),
      getPlayer: () => fakePlayer,
      getOrCreatePlayer: async () => fakePlayer,
      search: async ({ query }) => {
        if (query.includes('missing')) {
          return { loadType: 'empty', isEmpty: true, tracks: [] };
        }
        return { loadType: 'track', isTrack: true, tracks: [createTrack('resolved')] };
      },
    };
    const playerService = new PlayerService({ audioAdapter });
    const playbackService = new PlaybackService({ audioAdapter, playerService });
    const service = new PlaylistService({
      playlistRepo,
      audioAdapter,
      playbackService,
      playerService,
      maxPlaylistsPerUser: 2,
      maxTracksPerPlaylist: 2,
    });

    const created = service.createPlaylist({ userId: 'u1', guildId: 'g1', name: 'Chill Mix' });
    assert.equal(created.name, 'Chill Mix');

    // Ownership isolation: u2 cannot view/rename/delete u1's playlist
    assert.throws(() => service.viewPlaylist('u2', 'Chill Mix'), AppError);
    assert.throws(
      () => service.renamePlaylist({ userId: 'u2', oldName: 'Chill Mix', newName: 'Hack' }),
      AppError,
    );

    // Playlist limit enforcement
    service.createPlaylist({ userId: 'u1', guildId: 'g1', name: 'Workout' });
    assert.throws(
      () => service.createPlaylist({ userId: 'u1', guildId: 'g1', name: 'Third' }),
      /maximum of 2/,
    );

    // Add 2 tracks (one will fail re-resolution, one succeeds) and enforce maxTracksPerPlaylist
    await service.addTrack({
      message: createVoiceMessage('u1'),
      playlistName: 'Chill Mix',
      query: 'https://www.youtube.com/watch?v=good1',
    });
    playlistRepo.addTrack(created.id, createTrack('missing', { uri: 'https://www.youtube.com/watch?v=missing' }));
    await assert.rejects(
      () =>
        service.addTrack({
          message: createVoiceMessage('u1'),
          playlistName: 'Chill Mix',
          query: 'https://www.youtube.com/watch?v=third',
        }),
      /is full/,
    );

    // Load playlist reports partial failure cleanly
    const loaded = await service.loadPlaylist({
      message: createVoiceMessage('u1'),
      name: 'Chill Mix',
    });
    assert.equal(loaded.addedCount, 1);
    assert.equal(loaded.failedCount, 1);
    assert.equal(loaded.started, true);

    // Remove item 1 renumbers position 2 -> 1
    const removed = service.removeTrack({ userId: 'u1', playlistName: 'Chill Mix', rawPosition: '1' });
    assert.equal(removed.position, 1);
    const afterRemove = service.viewPlaylist('u1', 'Chill Mix');
    assert.equal(afterRemove.tracks.length, 1);
    assert.equal(afterRemove.tracks[0].position, 1);

    // Rename & Delete
    const renamed = service.renamePlaylist({
      userId: 'u1',
      oldName: 'Chill Mix',
      newName: 'Night Drive',
    });
    assert.equal(renamed.name, 'Night Drive');
    service.deletePlaylist({ userId: 'u1', name: 'Night Drive' });
    assert.equal(service.listPlaylists('u1').length, 1);

    conn.close();
  });

  it('persists 24/7 settings across reloads', () => {
    const conn = new SqliteConnection(':memory:');
    runMigrations(conn);

    const settingsRepo = new GuildSettingsRepository(conn);
    const service1 = new PlayerService({ audioAdapter: { getPlayer: () => null }, guildSettingsRepo: settingsRepo });
    service1.setTwentyFourSeven('g1', true);

    // Simulate process restart with new PlayerService reading same SQLite
    const service2 = new PlayerService({ audioAdapter: { getPlayer: () => null }, guildSettingsRepo: settingsRepo });
    assert.equal(service2.isTwentyFourSeven('g1'), true);

    conn.close();
  });

  it('persists safe queue metadata (no encoded stream blobs) and recovers partially', async () => {
    const safe = serializeSafeTrackMetadata(createTrack('1'));
    assert.equal('encoded' in safe, false);
    assert.equal(safe.uri, 'https://www.youtube.com/watch?v=1');

    const conn = new SqliteConnection(':memory:');
    runMigrations(conn);
    const snapshotRepo = new QueueSnapshotRepository(conn);

    const playerQueue = [];
    const fakePlayer = {
      guildId: 'g1',
      voiceChannelId: 'vc1',
      textChannelId: 'tc1',
      volume: 65,
      loop: 'queue',
      playing: false,
      current: null,
      queue: {
        tracks: [],
        add(items) {
          playerQueue.push(...items);
        },
      },
      setLoop(mode) {
        this.loop = mode;
      },
      async play() {
        this.current = playerQueue.shift();
        this.playing = true;
        return true;
      },
    };

    snapshotRepo.saveSnapshot({
      guildId: 'g1',
      voiceChannelId: 'vc1',
      textChannelId: 'tc1',
      volume: 65,
      loopMode: 'queue',
      current: createTrack('good'),
      queue: [createTrack('broken', { uri: 'https://www.youtube.com/watch?v=broken' })],
    });

    const recovery = new RecoveryService({
      snapshotRepo,
      audioAdapter: {
        getOrCreatePlayer: async () => fakePlayer,
        search: async ({ query }) => {
          if (query.includes('broken')) {
            return { loadType: 'empty', isEmpty: true, tracks: [] };
          }
          return { loadType: 'track', tracks: [createTrack('good-resolved')] };
        },
      },
    });

    const snap = snapshotRepo.getSnapshot('g1');
    const result = await recovery.recoverGuildSnapshot(snap);
    assert.equal(result.restoredCount, 1);
    assert.equal(result.skippedCount, 1);
    assert.equal(fakePlayer.loop, 'queue');
    assert.equal(fakePlayer.current.title, 'Song good-resolved');

    conn.close();
  });

  it('backs up and restores a file-backed SQLite database cleanly', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vodka-db-test-'));
    try {
      const dbPath = path.join(tempDir, 'vodka.sqlite');
      const backupPath = path.join(tempDir, 'vodka.bak.sqlite');

      const conn = new SqliteConnection(dbPath);
      runMigrations(conn);
      const personal = new PersonalRepository(conn);
      personal.saveTrack('user-1', createTrack('99'));
      conn.close();

      const writtenBackup = backupDatabase(dbPath, backupPath);
      assert.equal(fs.existsSync(writtenBackup), true);

      // Wipe original DB and restore from backup
      fs.unlinkSync(dbPath);
      const restored = restoreDatabase(writtenBackup, dbPath);
      assert.equal(restored.restoredTo, path.resolve(dbPath));

      const reopened = new SqliteConnection(dbPath);
      const reopenedPersonal = new PersonalRepository(reopened);
      const saved = reopenedPersonal.listSaved('user-1');
      assert.equal(saved.length, 1);
      assert.equal(saved[0].title, 'Song 99');
      reopened.close();
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
