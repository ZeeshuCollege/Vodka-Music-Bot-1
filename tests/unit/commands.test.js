import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Collection } from 'discord.js';
import { loadCommands } from '../../src/commands/index.js';
import { createCommandRouter, parsePrefixCommand } from '../../src/bot/commandRouter.js';
import { AppError } from '../../src/utils/errors.js';
import { createLogger } from '../../src/utils/logger.js';
import { PassThrough } from 'node:stream';

function createMockClient() {
  return {
    commands: new Collection(),
    aliases: new Collection(),
    ws: { ping: 42 },
  };
}

function createMockMessage(client, content, overrides = {}) {
  const replies = [];
  const edits = [];
  const message = {
    content,
    guildId: '1578012950030188575',
    channelId: '123456789012345678',
    author: { bot: false, id: '111111111111111111' },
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
    ...overrides,
  };
  return { message, replies, edits };
}

describe('prefix command parsing and execution', () => {
  it('parses prefix commands and ignores unrelated text', () => {
    assert.deepEqual(parsePrefixCommand(',ping', ','), { commandName: 'ping', args: [] });
    assert.deepEqual(parsePrefixCommand(',  Help  ping ', ','), {
      commandName: 'help',
      args: ['ping'],
    });
    assert.equal(parsePrefixCommand('ping', ','), null);
    assert.equal(parsePrefixCommand(',', ','), null);
  });

  it('loads ping, help, and audio commands with aliases', async () => {
    const client = createMockClient();
    const loaded = await loadCommands(client);

    assert.equal(loaded.includes('ping'), true);
    assert.equal(loaded.includes('help'), true);
    assert.equal(loaded.includes('audio'), true);
    assert.equal(client.aliases.get('latency'), 'ping');
    assert.equal(client.aliases.get('h'), 'help');
    assert.equal(client.aliases.get('node'), 'audio');
  });

  it('executes ,audio cleanly when node is offline or ready', async () => {
    const client = createMockClient();
    await loadCommands(client);
    const logger = createLogger({ level: 'silent', destination: new PassThrough() });
    const fakeAdapter = {
      getStatusSnapshot: () => ({
        initialized: true,
        ready: false,
        readyCount: 0,
        totalCount: 1,
        nodes: [
          {
            identifier: 'vodka-main',
            host: '127.0.0.1',
            port: 3000,
            secure: false,
            state: 'DISCONNECTED',
            connected: false,
            isNodeLink: false,
            latencyMs: null,
            stats: null,
          },
        ],
      }),
      pingNode: async () => null,
    };
    const router = createCommandRouter({
      env: { BOT_PREFIX: ',' },
      logger,
      audioAdapter: fakeAdapter,
    });

    const run = createMockMessage(client, ',audio');
    await router(run.message);
    assert.equal(run.replies.length, 1);
    assert.equal(run.replies[0].embeds[0].data.title, 'Vodka Music 1 — Audio Diagnostics');
  });

  it('executes ,ping and edits with latency embed', async () => {
    const client = createMockClient();
    await loadCommands(client);
    const logger = createLogger({ level: 'silent', destination: new PassThrough() });
    const router = createCommandRouter({ env: { BOT_PREFIX: ',' }, logger });

    const { message, replies, edits } = createMockMessage(client, ',ping');
    await router(message);

    assert.equal(replies.length, 1);
    assert.equal(edits.length, 1);
    assert.equal(edits[0].embeds[0].data.title, 'Vodka Music 1 — Pong');
  });

  it('executes ,help and ,help <command>', async () => {
    const client = createMockClient();
    await loadCommands(client);
    const logger = createLogger({ level: 'silent', destination: new PassThrough() });
    const router = createCommandRouter({ env: { BOT_PREFIX: ',' }, logger });

    const listRun = createMockMessage(client, ',help');
    await router(listRun.message);
    assert.equal(listRun.replies.length, 1);
    assert.equal(listRun.replies[0].embeds[0].data.title, 'Vodka Music 1 — Commands');

    const detailRun = createMockMessage(client, ',help ping');
    await router(detailRun.message);
    assert.equal(detailRun.replies.length, 1);
    assert.equal(detailRun.replies[0].embeds[0].data.title, 'Vodka Music 1 — ,ping');

    const unknownRun = createMockMessage(client, ',help nope');
    await router(unknownRun.message);
    assert.match(unknownRun.replies[0].content, /Unknown command/);
  });

  it('handles command errors safely without leaking internals', async () => {
    const client = createMockClient();
    client.commands.set('boom', {
      name: 'boom',
      description: 'Throws internal error',
      async execute() {
        throw new Error('Internal secret database stack detail');
      },
    });
    client.commands.set('safeboom', {
      name: 'safeboom',
      description: 'Throws AppError',
      async execute() {
        throw new AppError('Join a voice channel first.');
      },
    });

    const logger = createLogger({ level: 'silent', destination: new PassThrough() });
    const router = createCommandRouter({ env: { BOT_PREFIX: ',' }, logger });

    const internalRun = createMockMessage(client, ',boom');
    await router(internalRun.message);
    assert.equal(internalRun.replies[0].content.includes('Internal secret'), false);
    assert.match(internalRun.replies[0].content, /Something went wrong/);

    const appRun = createMockMessage(client, ',safeboom');
    await router(appRun.message);
    assert.equal(appRun.replies[0].content, 'Join a voice channel first.');
  });

  it('ignores bot messages and non-guild messages', async () => {
    const client = createMockClient();
    await loadCommands(client);
    const logger = createLogger({ level: 'silent', destination: new PassThrough() });
    const router = createCommandRouter({ env: { BOT_PREFIX: ',' }, logger });

    const botRun = createMockMessage(client, ',ping', { author: { bot: true } });
    await router(botRun.message);
    assert.equal(botRun.replies.length, 0);

    const dmRun = createMockMessage(client, ',ping', { inGuild: () => false });
    await router(dmRun.message);
    assert.equal(dmRun.replies.length, 0);
  });
});
