import { DEFAULTS } from '../../config/defaults.js';
import { AppError } from '../utils/errors.js';

/**
 * Validates and normalizes a user-supplied playlist name.
 * @param {string} rawName
 * @returns {string}
 */
export function normalizePlaylistName(rawName) {
  const name = String(rawName ?? '').trim().replace(/\s+/g, ' ');
  if (!name || name.length > 50) {
    throw new AppError('Playlist name must be between 1 and 50 characters.', {
      code: 'INVALID_PLAYLIST_NAME',
    });
  }
  if (/[\r\n\t]/.test(name)) {
    throw new AppError('Playlist name cannot contain line breaks or tabs.', {
      code: 'INVALID_PLAYLIST_NAME',
    });
  }
  return name;
}

/**
 * Manages user-owned playlists backed by PlaylistRepository.
 */
export class PlaylistService {
  /**
   * @param {{
   *   playlistRepo: import('../database/repositories/playlistRepository.js').PlaylistRepository,
   *   audioAdapter?: import('../audio/audioAdapter.js').AudioAdapter,
   *   playbackService?: import('./playbackService.js').PlaybackService,
   *   playerService?: import('./playerService.js').PlayerService,
   *   maxPlaylistsPerUser?: number,
   *   maxTracksPerPlaylist?: number
   * }} deps
   */
  constructor({
    playlistRepo,
    audioAdapter,
    playbackService,
    playerService,
    maxPlaylistsPerUser = DEFAULTS.MAX_PLAYLISTS_PER_USER,
    maxTracksPerPlaylist = DEFAULTS.MAX_TRACKS_PER_PLAYLIST,
  }) {
    this.playlistRepo = playlistRepo;
    this.audioAdapter = audioAdapter;
    this.playbackService = playbackService;
    this.playerService = playerService;
    this.maxPlaylistsPerUser = maxPlaylistsPerUser;
    this.maxTracksPerPlaylist = maxTracksPerPlaylist;
  }

  /**
   * Ensures a playlist exists and belongs to the requesting user.
   */
  requireOwnedPlaylist(userId, rawName) {
    const name = normalizePlaylistName(rawName);
    const playlist = this.playlistRepo.getByName(userId, name);
    if (!playlist || playlist.owner_user_id !== userId) {
      throw new AppError(`You do not have a playlist named **${name}**.`, {
        code: 'PLAYLIST_NOT_FOUND',
      });
    }
    return playlist;
  }

  createPlaylist({ userId, guildId, name }) {
    const cleanName = normalizePlaylistName(name);
    const currentCount = this.playlistRepo.countByOwner(userId);
    if (currentCount >= this.maxPlaylistsPerUser) {
      throw new AppError(
        `You have reached the maximum of ${this.maxPlaylistsPerUser} saved playlists.`,
        { code: 'PLAYLIST_LIMIT_REACHED' },
      );
    }

    const existing = this.playlistRepo.getByName(userId, cleanName);
    if (existing) {
      throw new AppError(`You already have a playlist named **${existing.name}**.`, {
        code: 'PLAYLIST_EXISTS',
      });
    }

    return this.playlistRepo.createPlaylist({
      ownerUserId: userId,
      guildId,
      name: cleanName,
    });
  }

  listPlaylists(userId) {
    return this.playlistRepo.listByOwner(userId);
  }

  viewPlaylist(userId, name) {
    const playlist = this.requireOwnedPlaylist(userId, name);
    const tracks = this.playlistRepo.getTracks(playlist.id);
    return { playlist, tracks };
  }

  async addTrack({ message, playlistName, query }) {
    const playlist = this.requireOwnedPlaylist(message.author.id, playlistName);
    const existingTracks = this.playlistRepo.getTracks(playlist.id);
    if (existingTracks.length >= this.maxTracksPerPlaylist) {
      throw new AppError(
        `Playlist **${playlist.name}** is full (limit: ${this.maxTracksPerPlaylist} tracks).`,
        { code: 'PLAYLIST_FULL' },
      );
    }

    let trackToSave;
    if (query && query.trim()) {
      if (!this.playbackService) {
        throw new AppError('Audio playback service is not initialized.', {
          code: 'AUDIO_UNAVAILABLE',
        });
      }
      const { result } = await this.playbackService.resolveQuery({
        query,
        requester: { id: message.author.id, username: message.author.username },
      });
      trackToSave = result.tracks[0];
    } else {
      const player = this.audioAdapter?.getPlayer(message.guildId);
      if (!player || !player.current) {
        throw new AppError(
          'Nothing is currently playing. Provide a song name/URL: `,playlist add <name> <song>`.',
          { code: 'NOTHING_PLAYING' },
        );
      }
      trackToSave = player.current;
    }

    const position = this.playlistRepo.addTrack(playlist.id, trackToSave);
    return { playlist, track: trackToSave, position };
  }

  removeTrack({ userId, playlistName, rawPosition }) {
    const playlist = this.requireOwnedPlaylist(userId, playlistName);
    const tracks = this.playlistRepo.getTracks(playlist.id);
    if (tracks.length === 0) {
      throw new AppError(`Playlist **${playlist.name}** is empty.`, {
        code: 'PLAYLIST_EMPTY',
      });
    }

    const str = String(rawPosition ?? '').trim();
    if (!/^\d+$/.test(str)) {
      throw new AppError(`Provide a valid 1-based track number (1–${tracks.length}).`, {
        code: 'INVALID_POSITION',
      });
    }
    const position = Number(str);
    if (position < 1 || position > tracks.length) {
      throw new AppError(`Track position must be between 1 and ${tracks.length}.`, {
        code: 'POSITION_OUT_OF_RANGE',
      });
    }

    const removed = this.playlistRepo.removeTrackAtPosition(playlist.id, position);
    return { playlist, removed, position };
  }

  renamePlaylist({ userId, oldName, newName }) {
    const playlist = this.requireOwnedPlaylist(userId, oldName);
    const cleanNewName = normalizePlaylistName(newName);

    const conflict = this.playlistRepo.getByName(userId, cleanNewName);
    if (conflict && conflict.id !== playlist.id) {
      throw new AppError(`You already have a playlist named **${conflict.name}**.`, {
        code: 'PLAYLIST_EXISTS',
      });
    }

    return this.playlistRepo.renamePlaylist(playlist.id, cleanNewName);
  }

  deletePlaylist({ userId, name }) {
    const playlist = this.requireOwnedPlaylist(userId, name);
    this.playlistRepo.deletePlaylist(playlist.id);
    return playlist;
  }

  /**
   * Re-resolves stored track metadata/URI into playable tracks and queues them.
   */
  async loadPlaylist({ message, name }) {
    if (!this.audioAdapter || !this.playbackService || !this.playerService) {
      throw new AppError('Audio playback service is not initialized.', {
        code: 'AUDIO_UNAVAILABLE',
      });
    }

    const playlist = this.requireOwnedPlaylist(message.author.id, name);
    const savedTracks = this.playlistRepo.getTracks(playlist.id);
    if (savedTracks.length === 0) {
      throw new AppError(`Playlist **${playlist.name}** has no tracks yet.`, {
        code: 'PLAYLIST_EMPTY',
      });
    }

    this.audioAdapter.requireReadyNode();

    const requester = {
      id: message.author.id,
      tag: message.author.tag,
      username: message.author.username,
    };

    const resolvedTracks = [];
    let failedCount = 0;

    for (const saved of savedTracks) {
      const lookupQuery = saved.source_uri || `${saved.title} ${saved.author}`;
      try {
        const res = await this.audioAdapter.search({
          query: lookupQuery,
          source: saved.source_uri ? 'youtube' : saved.source_name || 'youtube',
          requester,
        });
        if (res?.tracks?.length > 0 && !res.isError && res.loadType !== 'empty') {
          resolvedTracks.push(res.tracks[0]);
        } else {
          failedCount += 1;
        }
      } catch {
        failedCount += 1;
      }
    }

    if (resolvedTracks.length === 0) {
      throw new AppError(
        `None of the tracks in **${playlist.name}** could be resolved right now.`,
        { code: 'PLAYLIST_UNRESOLVABLE' },
      );
    }

    const outcome = await this.playerService.withGuildLock(message.guildId, async () => {
      const player = await this.playerService.ensurePlayerForMember(message);
      return this.playbackService.enqueueTracks(player, resolvedTracks);
    });

    return {
      playlist,
      ...outcome,
      failedCount,
    };
  }
}
