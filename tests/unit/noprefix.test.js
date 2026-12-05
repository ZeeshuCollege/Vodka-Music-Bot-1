import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Collection } from 'discord.js';
import { PassThrough } from 'node:stream';
import { SqliteConnection } from '../../src/database/connection.js';
import { runMigrations } from '../../src/database/migrate.js';
import { NoPrefixRepository } from '../../src/database/repositories/noPrefixRepository.js';
import { NoPrefixService } from '../../src/services/noPrefixService.js';
import { loadCommands } from '../../src/commands/index.js';
import { createCommandRouter, parseNoPrefixCommand } from '../../src/bot/commandRouter.js';
import { createLogger } from '../../src/utils/logger.js';

function setupNoPrefix(botOwnerId = '999999999999999999') {
  const conn = new SqliteConnection(':memory:');
  runMigrations(conn);
  const noPrefixRepo = new NoPrefixRepository(conn);
  const noPrefixService = new NoPrefixService({ noPrefixRepo, botOwnerId });
  return { conn, noPrefixRepo, noPrefixService };
}

function makeMsg(client, content, { userId = '111111111111111111', guildId = '222222222222222222' } = {}) {
  const replies = [];
  const edits = [];
  const message = {
    content,
    guildId,
    channelId: '333333333333333333',
    author: { bot: false, id: userId, tag: 'Tester#0001', username: 'Tester' },
    client,
    guild: null,
    channel: { isSendable: () => true },
    inGuild: () => true,
    reply: async (payload) => {
      replies.push(payload);
      return {
        edit: async (editPayload) => {
          edits.push(editPayload);
        },
      };
    },
  };
  return { message, replies, edits };
}

describe('No Prefix module and removal of lyrics/history', () => {
  it('loads np command, excludes removed lyrics and history, and leaves nowplaying intact', async () => {
    const client = { commands: new Collection(), aliases: new Collection(), ws: { ping: 20 } };
    const loaded = await loadCommands(client);

    assert.equal(loaded.includes('np'), true);
    assert.equal(loaded.includes('nowplaying'), true);
    assert.equal(loaded.includes('lyrics'), false);
    assert.equal(loaded.includes('history'), false);
    assert.equal(client.aliases.get('noprefix'), 'np');
    assert.equal(client.aliases.get('np'), undefined);
    assert.equal(client.commands.get('np').category, 'noprefix');
  });

  it('drops playback_history in migration 002 and manages user/guild NP in SQLite + Bot Owner forever', () => {
    const ownerId = '999999999999999999';
    const { conn, noPrefixService } = setupNoPrefix(ownerId);
    try {
      const historyTable = conn
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'playback_history'")
        .get();
      assert.equal(historyTable, undefined);

      // Owner always has NP in every server
      assert.equal(noPrefixService.hasNoPrefix(ownerId, '888888888888888888'), true);
      assert.equal(noPrefixService.hasNoPrefix(ownerId, '777777777777777777'), true);

      // Regular user denied by default
      assert.equal(noPrefixService.hasNoPrefix('111111111111111111', '222222222222222222'), false);

      // Add NP user -> active globally
      const addUserRes = noPrefixService.addUser('111111111111111111', ownerId);
      assert.equal(addUserRes.added, true);
      assert.equal(noPrefixService.hasNoPrefix('111111111111111111', '222222222222222222'), true);
      assert.equal(noPrefixService.hasNoPrefix('111111111111111111', '333333333333333333'), true);

      // Add NP guild -> all users in that guild only
      const addGuildRes = noPrefixService.addGuild('444444444444444444', 'Vodka Lounge', ownerId);
      assert.equal(addGuildRes.added, true);
      assert.equal(noPrefixService.hasNoPrefix('555555555555555555', '444444444444444444'), true);
      assert.equal(noPrefixService.hasNoPrefix('555555555555555555', '666666666666666666'), false);

      assert.equal(noPrefixService.listUsers().length, 1);
      assert.equal(noPrefixService.listGuilds()[0].guildName, 'Vodka Lounge');

      // Remove user & guild
      assert.equal(noPrefixService.removeUser('111111111111111111').removed, true);
      assert.equal(noPrefixService.hasNoPrefix('111111111111111111', '222222222222222222'), false);

      assert.equal(noPrefixService.removeGuild('444444444444444444').removed, true);
      assert.equal(noPrefixService.hasNoPrefix('555555555555555555', '444444444444444444'), false);
    } finally {
      conn.close();
    }
  });

  it('executes prefix-less commands only for NP users, NP guilds, and Bot Owner while ignoring normal chat', async () => {
    const ownerId = '999999999999999999';
    const { conn, noPrefixService } = setupNoPrefix(ownerId);
    try {
      assert.deepEqual(parseNoPrefixCommand('  ping  '), { commandName: 'ping', args: [] });

      const client = { commands: new Collection(), aliases: new Collection(), ws: { ping: 19 } };
      await loadCommands(client);
      const logger = createLogger({ level: 'silent', destination: new PassThrough() });
      const router = createCommandRouter({
        env: { BOT_PREFIX: ',', BOT_OWNER_ID: ownerId },
        logger,
        noPrefixService,
      });

      // Normal user without prefix -> ignored
      const r1 = makeMsg(client, 'ping', { userId: '111111111111111111' });
      await router(r1.message);
      assert.equal(r1.replies.length, 0);

      // Normal user checking ,np pricing -> works with prefix for everyone
      const rInfo = makeMsg(client, ',np', { userId: '111111111111111111' });
      await router(rInfo.message);
      const infoJson = JSON.stringify(rInfo.replies[0].embeds[0].toJSON());
      assert.match(infoJson, /Users - 69\/month/);
      assert.match(infoJson, /Guilds - 149\/month/);

      // Non-owner cannot run np add
      const rDenied = makeMsg(client, ',np add 111111111111111111', {
        userId: '111111111111111111',
      });
      await router(rDenied.message);
      const deniedText = rDenied.replies[0]?.content ?? '';
      assert.match(deniedText, /bot owner/i);

      // Bot owner runs prefixless "np add <@user>" in ANY server
      const rOwnerAddUser = makeMsg(client, 'np add <@111111111111111111>', {
        userId: ownerId,
        guildId: '777777777777777777',
      });
      await router(rOwnerAddUser.message);
      assert.match(rOwnerAddUser.replies[0].content, /111111111111111111/);

      // That user can now run commands without prefix
      const rUserNp = makeMsg(client, 'ping', {
        userId: '111111111111111111',
        guildId: '888888888888888888',
      });
      await router(rUserNp.message);
      assert.equal(rUserNp.replies.length, 1);

      // Normal chat from an NP user is silently ignored
      const rChat = makeMsg(client, 'hello how are you', {
        userId: '111111111111111111',
        guildId: '888888888888888888',
      });
      await router(rChat.message);
      assert.equal(rChat.replies.length, 0);

      // Bot owner adds a guild with multi-word name
      const rAddGuild = makeMsg(client, 'np add 444444444444444444 Chill Music Club', {
        userId: ownerId,
      });
      await router(rAddGuild.message);
      assert.match(rAddGuild.replies[0].content, /Chill Music Club/);

      // Another non-NP user can run commands without prefix inside that guild only
      const rGuildUserIn = makeMsg(client, 'ping', {
        userId: '555555555555555555',
        guildId: '444444444444444444',
      });
      await router(rGuildUserIn.message);
      assert.equal(rGuildUserIn.replies.length, 1);

      const rGuildUserOut = makeMsg(client, 'ping', {
        userId: '555555555555555555',
        guildId: '999999999999999990',
      });
      await router(rGuildUserOut.message);
      assert.equal(rGuildUserOut.replies.length, 0);

      // Owner runs ulist & glist
      const rUlist = makeMsg(client, 'np ulist', { userId: ownerId });
      await router(rUlist.message);
      assert.match(rUlist.replies[0].embeds[0].data.description, /111111111111111111/);

      const rGlist = makeMsg(client, 'np glist', { userId: ownerId });
      await router(rGlist.message);
      assert.match(rGlist.replies[0].embeds[0].data.description, /Chill Music Club/);

      // Owner removes user with "rem" alias and removes guild with "remove"
      const rRemUser = makeMsg(client, 'np rem <@111111111111111111>', { userId: ownerId });
      await router(rRemUser.message);
      assert.match(rRemUser.replies[0].content, /Removed/);

      const rRemGuild = makeMsg(client, 'np remove 444444444444444444', { userId: ownerId });
      await router(rRemGuild.message);
      assert.match(rRemGuild.replies[0].content, /Chill Music Club/);

      // Verify both user and guild no longer have NP
      const rAfterRem = makeMsg(client, 'ping', {
        userId: '555555555555555555',
        guildId: '444444444444444444',
      });
      await router(rAfterRem.message);
      assert.equal(rAfterRem.replies.length, 0);
    } finally {
      conn.close();
    }
  });
});
