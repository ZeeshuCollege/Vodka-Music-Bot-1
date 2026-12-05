/**
 * Persists safe queue metadata snapshots and performs best-effort re-resolution on restart.
 * Never persists signed audio stream URLs or tokens.
 */
export class RecoveryService {
  /**
   * @param {{
   *   snapshotRepo: import('../database/repositories/queueSnapshotRepository.js').QueueSnapshotRepository,
   *   audioAdapter: import('../audio/audioAdapter.js').AudioAdapter,
   *   logger?: import('pino').Logger
   * }} deps
   */
  constructor({ snapshotRepo, audioAdapter, logger }) {
    this.snapshotRepo = snapshotRepo;
    this.audioAdapter = audioAdapter;
    this.logger = logger;
    this.recoveryAttempted = false;
  }

  /**
   * Saves a single player's safe metadata snapshot (or clears it if empty).
   * @param {import('moonlink.js').Player} player
   */
  persistPlayer(player) {
    if (!player || player.destroyed) return;
    const queue = player.queue?.tracks ?? [];
    if (!player.current && queue.length === 0) {
      this.snapshotRepo.deleteSnapshot(player.guildId);
      return;
    }

    this.snapshotRepo.saveSnapshot({
      guildId: player.guildId,
      voiceChannelId: player.voiceChannelId,
      textChannelId: player.textChannelId,
      volume: player.volume,
      loopMode: player.loop || 'off',
      current: player.current,
      queue,
    });
  }

  clearSnapshot(guildId) {
    this.snapshotRepo.deleteSnapshot(guildId);
  }

  /**
   * Persists all active players during graceful shutdown.
   */
  persistAllActivePlayers() {
    const players = this.audioAdapter?.manager?.players?.all ?? [];
    for (const player of players) {
      if (!player.destroyed && (player.current || player.queue?.size > 0)) {
        this.persistPlayer(player);
      }
    }
  }

  /**
   * Attempts best-effort queue metadata recovery for guilds with active listeners in voice.
   * @param {{ client: import('discord.js').Client }} deps
   */
  async recoverOnReady({ client }) {
    if (this.recoveryAttempted) return [];
    this.recoveryAttempted = true;

    const snapshots = this.snapshotRepo.listAllSnapshots();
    if (snapshots.length === 0) return [];

    const results = [];

    for (const snap of snapshots) {
      try {
        const guild = client.guilds.cache.get(snap.guildId);
        const voiceChannel = guild?.channels?.cache?.get(snap.voiceChannelId);
        const hasHumanListener = Boolean(
          voiceChannel?.members?.some?.((member) => !member.user?.bot),
        );

        if (!guild || !voiceChannel || !hasHumanListener) {
          this.snapshotRepo.deleteSnapshot(snap.guildId);
          continue;
        }

        const outcome = await this.recoverGuildSnapshot(snap);
        results.push(outcome);

        if (outcome.restoredCount > 0 || outcome.skippedCount > 0) {
          const textChannel = guild.channels.cache.get(snap.textChannelId);
          if (textChannel?.isSendable?.()) {
            const msg =
              outcome.skippedCount > 0
                ? `Recovered **${outcome.restoredCount}** track(s) after restart (**${outcome.skippedCount}** could not be re-resolved).`
                : `Recovered **${outcome.restoredCount}** track(s) after restart.`;
            await textChannel.send({ content: msg }).catch(() => {});
          }
        }
      } catch (error) {
        this.logger?.warn({ err: error, guildId: snap.guildId }, 'Failed queue recovery for guild');
      } finally {
        this.snapshotRepo.deleteSnapshot(snap.guildId);
      }
    }

    return results;
  }

  /**
   * Re-resolves a single guild snapshot via AudioAdapter.
   * @param {ReturnType<import('../database/repositories/queueSnapshotRepository.js').QueueSnapshotRepository['getSnapshot']>} snap
   */
  async recoverGuildSnapshot(snap) {
    const rawTracks = [snap.current, ...(snap.queue ?? [])].filter(Boolean);
    if (rawTracks.length === 0) {
      return { guildId: snap.guildId, restoredCount: 0, skippedCount: 0 };
    }

    const resolvedTracks = [];
    let skippedCount = 0;

    for (const item of rawTracks) {
      const query = item.uri || `${item.title} ${item.author}`;
      try {
        const res = await this.audioAdapter.search({
          query,
          source: item.uri ? 'youtube' : item.sourceName || 'youtube',
          requester: item.requester ?? { id: null, username: 'Recovered' },
        });
        if (res?.tracks?.length > 0 && !res.isError && res.loadType !== 'empty') {
          resolvedTracks.push(res.tracks[0]);
        } else {
          skippedCount += 1;
        }
      } catch {
        skippedCount += 1;
      }
    }

    if (resolvedTracks.length === 0) {
      return { guildId: snap.guildId, restoredCount: 0, skippedCount };
    }

    const player = await this.audioAdapter.getOrCreatePlayer({
      guildId: snap.guildId,
      voiceChannelId: snap.voiceChannelId,
      textChannelId: snap.textChannelId,
      volume: snap.volume,
    });

    if (snap.loopMode && snap.loopMode !== 'off') {
      player.setLoop(snap.loopMode);
    }

    player.queue.add(resolvedTracks);
    if (!player.playing && !player.current) {
      await player.play();
    }

    return {
      guildId: snap.guildId,
      restoredCount: resolvedTracks.length,
      skippedCount,
    };
  }
}
