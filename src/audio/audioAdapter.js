import { AppError } from '../utils/errors.js';
import { translateSourceError } from './sourceResolver.js';

/**
 * Isolates Moonlink.js behind an application adapter so commands and services
 * never depend directly on Moonlink internals.
 */
export class AudioAdapter {
  /**
   * @param {{
   *   manager: import('moonlink.js').Manager,
   *   logger: import('pino').Logger,
   *   clearRecoveryTimers?: () => void,
   *   setShuttingDown?: (value: boolean) => void
   * }} deps
   */
  constructor({ manager, logger, clearRecoveryTimers, setShuttingDown }) {
    this.manager = manager;
    this.logger = logger;
    this.clearRecoveryTimers = clearRecoveryTimers ?? (() => {});
    this.setShuttingDown = setShuttingDown ?? (() => {});
    this.isShutdown = false;
  }

  /**
   * Searches or loads a track/playlist through a ready node.
   * @param {{ query: string, source?: string, requester?: unknown }} options
   */
  async search({ query, source = 'youtube', requester }) {
    this.requireReadyNode();
    try {
      return await this.manager.search({ query, source, requester });
    } catch (error) {
      throw translateSourceError(error);
    }
  }

  /**
   * Returns an existing guild player if present and not destroyed.
   * @param {string} guildId
   */
  getPlayer(guildId) {
    const player = this.manager.players.get(guildId);
    if (!player || player.destroyed) return null;
    return player;
  }

  /**
   * Retrieves an active guild player or creates and connects a new one.
   * @param {{
   *   guildId: string,
   *   voiceChannelId: string,
   *   textChannelId: string,
   *   volume?: number
   * }} options
   */
  async getOrCreatePlayer({ guildId, voiceChannelId, textChannelId, volume }) {
    this.requireReadyNode();

    const existing = this.getPlayer(guildId);
    if (existing) {
      if (textChannelId && existing.textChannelId !== textChannelId) {
        existing.setTextChannelId(textChannelId);
      }
      return existing;
    }

    const player = this.manager.players.create({
      guildId,
      voiceChannelId,
      textChannelId,
      volume,
      autoLeave: false,
      selfDeaf: true,
    });

    if (!player.connected) {
      await player.connect({ selfDeaf: true, selfMute: false });
    }

    return player;
  }

  /**
   * Destroys a guild player cleanly if present.
   * @param {string} guildId
   * @param {string} [reason]
   */
  async destroyPlayer(guildId, reason = 'User requested disconnect') {
    const player = this.getPlayer(guildId);
    if (!player) return false;
    await player.destroy(reason);
    return true;
  }

  /**
   * Returns true when at least one audio node is in READY state.
   * @returns {boolean}
   */
  isReady() {
    return Boolean(this.manager.hasReadyNodes);
  }

  /**
   * Returns the first ready node or throws a safe user-facing AppError.
   */
  requireReadyNode() {
    const node = this.manager.readyNodes?.[0];
    if (!node) {
      throw new AppError(
        'Audio server is temporarily unavailable. Please try again shortly.',
        { code: 'AUDIO_NODE_UNAVAILABLE' },
      );
    }
    return node;
  }

  /**
   * Returns sanitized node status information (never includes passwords or tokens).
   */
  getNodesStatus() {
    const nodes = [...this.manager.nodes.nodes.values()];
    return nodes.map((node) => ({
      identifier: node.identifier,
      host: node.host,
      port: node.port,
      secure: Boolean(node.secure),
      state: String(node.state ?? 'unknown'),
      connected: Boolean(node.connected),
      destroyed: Boolean(node.destroyed),
      isNodeLink: Boolean(node.isNodeLink),
      sessionId: node.sessionId || null,
      latencyMs: Number.isFinite(node.latency) && node.latency >= 0 ? Math.round(node.latency) : null,
      stats: node.stats
        ? {
            players: node.stats.players ?? 0,
            playingPlayers: node.stats.playingPlayers ?? 0,
            uptimeMs: node.stats.uptime ?? 0,
            memoryUsedMb: node.stats.memory?.used
              ? Number((node.stats.memory.used / (1024 * 1024)).toFixed(1))
              : null,
            cpuSystemLoadPct:
              typeof node.stats.cpu?.systemLoad === 'number'
                ? Number((node.stats.cpu.systemLoad * 100).toFixed(1))
                : null,
          }
        : null,
    }));
  }

  /**
   * Measures live REST/WS latency against the first ready (or matching) node if connected.
   * @param {string} [identifier]
   * @returns {Promise<number | null>}
   */
  async pingNode(identifier) {
    const target = identifier
      ? this.manager.nodes.nodes.get(identifier)
      : this.manager.readyNodes?.[0];

    if (!target || !target.connected) {
      return null;
    }

    try {
      const ms = await target.ping();
      return Number.isFinite(ms) ? Math.round(ms) : null;
    } catch (error) {
      this.logger.warn({ err: error, identifier: target.identifier }, 'Audio node ping failed');
      return null;
    }
  }

  /**
   * Summarizes overall audio readiness for health checks and diagnostic commands.
   */
  getStatusSnapshot() {
    const nodes = this.getNodesStatus();
    const readyCount = this.manager.readyNodes?.length ?? 0;
    return {
      initialized: Boolean(this.manager.initialized),
      ready: readyCount > 0,
      readyCount,
      totalCount: nodes.length,
      nodes,
    };
  }

  /**
   * Gracefully tears down recovery timers, active nodes, idle monitor, and manager database.
   */
  async shutdown() {
    if (this.isShutdown) return;
    this.isShutdown = true;
    this.setShuttingDown(true);
    this.clearRecoveryTimers();

    if (this.manager.idleCheckInterval) {
      clearInterval(this.manager.idleCheckInterval);
      this.manager.idleCheckInterval = undefined;
    }

    for (const node of this.manager.nodes.nodes.values()) {
      if (node.reconnectTimeout) {
        clearTimeout(node.reconnectTimeout);
        node.reconnectTimeout = undefined;
      }
      if (!node.destroyed) {
        try {
          await node.destroy();
        } catch (error) {
          this.logger.warn({ err: error, identifier: node.identifier }, 'Error destroying audio node');
        }
      }
    }

    if (this.manager.database && typeof this.manager.database.shutdown === 'function') {
      try {
        await this.manager.database.shutdown();
      } catch (error) {
        this.logger.warn({ err: error }, 'Error shutting down Moonlink database');
      }
    }
  }
}
