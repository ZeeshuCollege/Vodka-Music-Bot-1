import { EventEmitter } from 'node:events';
import { LocalPlayer } from './localPlayer.js';
import { searchAudioTracks } from './extractors.js';

class PlayerRegistry extends Map {
  get all() {
    return [...this.values()];
  }
}

/**
 * In-process audio manager replacing external NodeLink/Moonlink servers.
 */
export class LocalManager extends EventEmitter {
  /**
   * @param {{
   *   client: import('discord.js').Client,
   *   logger?: import('pino').Logger,
   *   searchFn?: typeof searchAudioTracks
   * }} deps
   */
  constructor({ client, logger, searchFn = searchAudioTracks }) {
    super();
    this.client = client;
    this.logger = logger;
    this.searchFn = searchFn;
    this.initialized = true;
    this.players = new PlayerRegistry();
  }

  async search({ query, source = 'youtube', requester }) {
    return this.searchFn({ query, source, requester });
  }

  createPlayer(options) {
    const existing = this.players.get(options.guildId);
    if (existing && !existing.destroyed) {
      return existing;
    }
    const player = new LocalPlayer({
      manager: this,
      logger: this.logger,
      ...options,
    });
    this.players.set(options.guildId, player);
    this.emit('playerCreate', player);
    return player;
  }

  async shutdown() {
    for (const player of this.players.all) {
      await player.destroy('Shutdown');
    }
    this.players.clear();
  }
}
