import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { buildNodeConfig } from '../../src/audio/createManager.js';
import { calculateBackoffWithJitter, registerNodeEvents } from '../../src/audio/nodeEvents.js';
import { AudioAdapter } from '../../src/audio/audioAdapter.js';
import { createLogger } from '../../src/utils/logger.js';
import { AppError } from '../../src/utils/errors.js';

function createFakeManager(nodeOverrides = {}) {
  const manager = new EventEmitter();
  const nodeMap = new Map();
  const defaultNode = {
    identifier: 'vodka-main',
    host: '127.0.0.1',
    port: 3000,
    secure: false,
    state: 'READY',
    connected: true,
    destroyed: false,
    isNodeLink: true,
    sessionId: 'sess-123',
    latency: 18,
    stats: {
      players: 1,
      playingPlayers: 1,
      uptime: 5000,
      memory: { used: 64 * 1024 * 1024 },
      cpu: { systemLoad: 0.12 },
    },
    async ping() {
      return 14;
    },
    async destroy() {
      this.destroyed = true;
      this.connected = false;
      this.state = 'DESTROYED';
    },
    ...nodeOverrides,
  };
  nodeMap.set(defaultNode.identifier, defaultNode);

  manager.initialized = true;
  manager.nodes = {
    nodes: nodeMap,
    add(cfg) {
      nodeMap.set(cfg.identifier, { ...defaultNode, ...cfg, destroyed: false, connect() {} });
    },
  };
  Object.defineProperty(manager, 'readyNodes', {
    get() {
      return [...nodeMap.values()].filter((n) => n.state === 'READY');
    },
  });
  Object.defineProperty(manager, 'hasReadyNodes', {
    get() {
      return manager.readyNodes.length > 0;
    },
  });
  manager.database = {
    shutdownCalled: false,
    async shutdown() {
      this.shutdownCalled = true;
    },
  };
  return { manager, nodeMap, defaultNode };
}

describe('audio configuration and adapter', () => {
  it('maps validated env into Moonlink node config', () => {
    const config = buildNodeConfig({
      NODELINK_IDENTIFIER: 'vodka-main',
      NODELINK_HOST: '127.0.0.1',
      NODELINK_PORT: 3000,
      NODELINK_PASSWORD: 'secret-password',
      NODELINK_SECURE: false,
    });

    assert.equal(config.identifier, 'vodka-main');
    assert.equal(config.host, '127.0.0.1');
    assert.equal(config.port, 3000);
    assert.equal(config.password, 'secret-password');
    assert.equal(config.secure, false);
  });

  it('calculates bounded exponential backoff with jitter', () => {
    assert.equal(calculateBackoffWithJitter(1, 5000, 60000, () => 0), 5000);
    assert.equal(calculateBackoffWithJitter(2, 5000, 60000, () => 0), 10000);
    assert.equal(calculateBackoffWithJitter(10, 5000, 60000, () => 1), 60000);
  });

  it('reports sanitized node status without exposing passwords and handles offline nodes', async () => {
    const logger = createLogger({ level: 'silent', destination: new PassThrough() });
    const { manager } = createFakeManager({ password: 'must-not-appear' });
    const adapter = new AudioAdapter({ manager, logger });

    assert.equal(adapter.isReady(), true);
    assert.equal(await adapter.pingNode(), 14);

    const snapshot = adapter.getStatusSnapshot();
    assert.equal(snapshot.ready, true);
    assert.equal(snapshot.readyCount, 1);
    assert.equal(JSON.stringify(snapshot).includes('must-not-appear'), false);

    // Offline node behavior
    const offline = createFakeManager({ state: 'DISCONNECTED', connected: false });
    const offlineAdapter = new AudioAdapter({ manager: offline.manager, logger });
    assert.equal(offlineAdapter.isReady(), false);
    assert.equal(await offlineAdapter.pingNode(), null);
    assert.throws(() => offlineAdapter.requireReadyNode(), AppError);
  });

  it('shuts down nodes and manager database cleanly', async () => {
    const logger = createLogger({ level: 'silent', destination: new PassThrough() });
    const { manager, defaultNode } = createFakeManager();
    let shuttingDown = false;

    const events = registerNodeEvents(manager, {
      logger,
      nodeConfig: { identifier: 'vodka-main' },
      isShuttingDown: () => shuttingDown,
    });

    const adapter = new AudioAdapter({
      manager,
      logger,
      clearRecoveryTimers: events.clearAllRecoveryTimers,
      setShuttingDown: (val) => {
        shuttingDown = val;
      },
    });

    await adapter.shutdown();
    assert.equal(shuttingDown, true);
    assert.equal(defaultNode.destroyed, true);
    assert.equal(manager.database.shutdownCalled, true);
  });
});
