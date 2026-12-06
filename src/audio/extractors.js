import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { StreamType, createAudioResource } from '@discordjs/voice';
import ffmpegStaticPath from 'ffmpeg-static';
import { Innertube } from 'youtubei.js';
import spotifyUrlInfoFactory from 'spotify-url-info';
import YouTubeSRModule from 'youtube-sr';
import { AppError } from '../utils/errors.js';

const YouTubeSR = YouTubeSRModule?.default ?? YouTubeSRModule;
const spotifyUrlInfo = spotifyUrlInfoFactory(fetch);

const IOS_USER_AGENT =
  'com.google.ios.youtube/19.45.4 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X;)';
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const FFMPEG_FILTERS = Object.freeze({
  reset: null,
  'bassboost-medium': 'bass=g=8,acompressor',
  nightcore: 'asetrate=48000*1.22,aresample=48000,atempo=1.02',
  vaporwave: 'asetrate=48000*0.82,aresample=48000,atempo=0.98',
  '8d': 'apulsator=hz=0.125',
  karaoke: 'stereotools=mlev=0.05',
  pop: 'equalizer=f=100:t=q:w=1:g=3,equalizer=f=3000:t=q:w=1:g=4',
  soft: 'lowpass=f=4500',
  'double-time': 'atempo=1.5',
});

let innertubePromise = null;
let cachedSoundCloudClientId = null;
let resolvedYtDlpPromise = null;

function getYtDlpDownloadInfo() {
  if (process.platform === 'win32') {
    return {
      filename: 'yt-dlp.exe',
      url: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe',
    };
  }
  if (process.platform === 'darwin') {
    return {
      filename: 'yt-dlp',
      url: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos',
    };
  }
  if (process.arch === 'arm64' || process.arch === 'aarch64') {
    return {
      filename: 'yt-dlp',
      url: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux_aarch64',
    };
  }
  return {
    filename: 'yt-dlp',
    url: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux',
  };
}

/**
 * Resolves yt-dlp from env, PATH, cached data/bin/, or downloads the standalone release binary once.
 * Standalone Linux/Windows binaries do not require Python.
 * @param {import('pino').Logger} [logger]
 */
export async function resolveYtDlpBinary(logger) {
  if (!resolvedYtDlpPromise) {
    resolvedYtDlpPromise = (async () => {
      const envBin = process.env.YTDLP_PATH?.trim();
      if (envBin && fs.existsSync(envBin)) {
        return envBin;
      }

      const { filename, url } = getYtDlpDownloadInfo();
      const localBin = path.resolve('data', 'bin', filename);
      if (fs.existsSync(localBin)) {
        return localBin;
      }

      const pathCheck = spawnSync('yt-dlp', ['--version'], {
        stdio: 'ignore',
        timeout: 4000,
      });
      if (pathCheck.status === 0) {
        return 'yt-dlp';
      }

      try {
        logger?.info({ url, localBin }, 'Downloading standalone yt-dlp binary for YouTube playback');
        fs.mkdirSync(path.dirname(localBin), { recursive: true });
        const res = await fetch(url, { redirect: 'follow' });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const buf = Buffer.from(await res.arrayBuffer());
        const tmp = `${localBin}.tmp-${process.pid}`;
        fs.writeFileSync(tmp, buf);
        if (process.platform !== 'win32') {
          fs.chmodSync(tmp, 0o755);
        }
        fs.renameSync(tmp, localBin);
        return localBin;
      } catch (err) {
        logger?.warn({ err }, 'Could not provision standalone yt-dlp binary');
        return null;
      }
    })();
  }
  return resolvedYtDlpPromise;
}

/**
 * Lazily initializes and caches a shared Innertube client.
 */
export async function getInnertube() {
  if (!innertubePromise) {
    innertubePromise = Innertube.create({ generate_session_locally: true }).catch((err) => {
      innertubePromise = null;
      throw err;
    });
  }
  return innertubePromise;
}

/**
 * Returns the static FFmpeg binary path if installed.
 */
export function getFfmpegPath() {
  return ffmpegStaticPath || null;
}

function makeTrack({
  identifier,
  title,
  author = 'Unknown Artist',
  duration = 0,
  isStream = false,
  uri,
  artworkUrl = null,
  sourceName = 'youtube',
  requester = null,
  userData = {},
}) {
  const safeId = String(identifier || uri || crypto.randomBytes(6).toString('hex'));
  return {
    identifier: safeId,
    encoded: uri || safeId,
    title: String(title || 'Unknown Title').trim() || 'Unknown Title',
    author: String(author || 'Unknown Artist').trim() || 'Unknown Artist',
    duration: isStream ? 0 : Math.max(0, Number(duration) || 0),
    isStream: Boolean(isStream),
    isSeekable: !isStream,
    uri: uri || `https://www.youtube.com/watch?v=${safeId}`,
    artworkUrl: artworkUrl || null,
    thumbnail: artworkUrl || null,
    sourceName,
    requester,
    userData: { ...userData },
  };
}

function extractYouTubeVideoId(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id || null;
    }
    if (parsed.searchParams.has('v')) {
      return parsed.searchParams.get('v');
    }
    const shorts = parsed.pathname.match(/^\/(?:shorts|live|embed)\/([a-zA-Z0-9_-]{6,})/);
    if (shorts) return shorts[1];
    return null;
  } catch {
    return null;
  }
}

function extractYouTubePlaylistId(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.searchParams.get('list');
  } catch {
    return null;
  }
}

function pickThumbnail(thumbs) {
  if (!Array.isArray(thumbs) || thumbs.length === 0) return null;
  return thumbs[0]?.url || thumbs[thumbs.length - 1]?.url || null;
}

function mapInnertubeSearchVideo(v, sourceName, requester) {
  const id = v?.id || v?.video_id;
  if (!id) return null;
  const durationSec = Number(v?.duration?.seconds ?? 0);
  const isLive = Boolean(v?.is_live || (durationSec === 0 && v?.duration?.text === 'LIVE'));
  const titleText =
    v?.title?.toString?.() ?? v?.title?.text ?? (typeof v?.title === 'string' ? v.title : 'Unknown');
  const authorText =
    v?.author?.name ??
    v?.artists?.map((a) => a?.name).filter(Boolean).join(', ') ??
    'Unknown Artist';

  return makeTrack({
    identifier: id,
    title: titleText,
    author: authorText,
    duration: durationSec * 1000,
    isStream: isLive,
    uri: `https://www.youtube.com/watch?v=${id}`,
    artworkUrl: pickThumbnail(v?.thumbnails) || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    sourceName,
    requester,
  });
}

async function searchYouTube(term, sourceName, requester) {
  const yt = await getInnertube();

  if (sourceName === 'youtubemusic') {
    try {
      const ytmRes = await yt.music.search(term, { type: 'song' });
      const items = ytmRes?.songs?.contents ?? [];
      const mapped = items
        .map((song) => mapInnertubeSearchVideo(song, 'youtubemusic', requester))
        .filter(Boolean)
        .slice(0, 8);
      if (mapped.length > 0) {
        return { loadType: 'search', isPlaylist: false, playlistInfo: null, tracks: mapped };
      }
    } catch {
      // Fallback cleanly to standard YouTube search
    }
  }

  try {
    const res = await yt.search(term, { type: 'video' });
    const mapped = (res?.videos ?? [])
      .map((v) => mapInnertubeSearchVideo(v, sourceName, requester))
      .filter(Boolean)
      .slice(0, 8);
    if (mapped.length > 0) {
      return { loadType: 'search', isPlaylist: false, playlistInfo: null, tracks: mapped };
    }
  } catch {
    // Fallback to youtube-sr below
  }

  const sr = await YouTubeSR.search(term, { limit: 8, type: 'video' });
  const mappedSr = (sr ?? [])
    .filter((v) => v?.id)
    .map((v) =>
      makeTrack({
        identifier: v.id,
        title: v.title,
        author: v.channel?.name || 'Unknown Artist',
        duration: Number(v.duration ?? 0),
        isStream: Boolean(v.live),
        uri: `https://www.youtube.com/watch?v=${v.id}`,
        artworkUrl: v.thumbnail?.url || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
        sourceName,
        requester,
      }),
    );

  return {
    loadType: mappedSr.length > 0 ? 'search' : 'empty',
    isPlaylist: false,
    playlistInfo: null,
    tracks: mappedSr,
  };
}

async function loadYouTubeUrl(url, sourceName, requester) {
  const yt = await getInnertube();
  const videoId = extractYouTubeVideoId(url);
  const playlistId = extractYouTubePlaylistId(url);

  if (playlistId && !videoId) {
    const playlist = await yt.getPlaylist(playlistId);
    const tracks = (playlist?.videos ?? [])
      .map((v) => mapInnertubeSearchVideo(v, sourceName, requester))
      .filter(Boolean);
    return {
      loadType: tracks.length > 0 ? 'playlist' : 'empty',
      isPlaylist: true,
      playlistInfo: { name: playlist?.info?.title || 'YouTube Playlist' },
      tracks,
    };
  }

  if (!videoId) {
    return { loadType: 'empty', isPlaylist: false, playlistInfo: null, tracks: [] };
  }

  const info = await yt.getBasicInfo(videoId, { client: 'IOS' });
  const details = info?.basic_info;
  const track = makeTrack({
    identifier: videoId,
    title: details?.title || 'Unknown Title',
    author: details?.author || details?.channel?.name || 'Unknown Artist',
    duration: Number(details?.duration ?? 0) * 1000,
    isStream: Boolean(details?.is_live),
    uri: `https://www.youtube.com/watch?v=${videoId}`,
    artworkUrl:
      pickThumbnail(details?.thumbnail) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    sourceName,
    requester,
  });

  return { loadType: 'track', isPlaylist: false, playlistInfo: null, tracks: [track] };
}

async function loadSpotifyUrl(url, requester) {
  const data = await spotifyUrlInfo.getData(url);
  if (!data) {
    return { loadType: 'empty', isPlaylist: false, playlistInfo: null, tracks: [] };
  }

  if (data.type === 'track') {
    const artist = data.artists?.map((a) => a.name).filter(Boolean).join(', ') || 'Unknown Artist';
    const title = data.name || 'Unknown Track';
    const track = makeTrack({
      identifier: data.id || url,
      title,
      author: artist,
      duration: Number(data.duration ?? 0),
      isStream: false,
      uri: url,
      artworkUrl: data.coverArt?.sources?.[0]?.url || null,
      sourceName: 'spotify',
      requester,
      userData: { mirrorQuery: `${title} ${artist}` },
    });
    return { loadType: 'track', isPlaylist: false, playlistInfo: null, tracks: [track] };
  }

  const rawTracks = await spotifyUrlInfo.getTracks(url);
  const tracks = (rawTracks ?? []).map((t) => {
    const title = t?.name || 'Unknown Track';
    const artist = t?.artist || t?.artists?.map((a) => a.name).filter(Boolean).join(', ') || 'Unknown';
    return makeTrack({
      identifier: t?.uri || `${title}-${artist}`,
      title,
      author: artist,
      duration: Number(t?.duration ?? 0),
      isStream: false,
      uri: t?.uri || url,
      artworkUrl: null,
      sourceName: 'spotify',
      requester,
      userData: { mirrorQuery: `${title} ${artist}` },
    });
  });

  return {
    loadType: tracks.length > 0 ? 'playlist' : 'empty',
    isPlaylist: true,
    playlistInfo: { name: data.name || 'Spotify Playlist' },
    tracks,
  };
}

function decodeHtmlEntities(str) {
  return String(str ?? '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

async function loadBandcampUrl(url, requester) {
  const res = await fetch(url, { headers: { 'User-Agent': BROWSER_USER_AGENT } });
  if (!res.ok) {
    throw new AppError(`Bandcamp returned HTTP ${res.status}.`, { code: 'PLAYBACK_FAILED' });
  }
  const html = await res.text();
  const attrMatch = html.match(/data-tralbum="([^"]+)"/);
  if (!attrMatch) {
    return { loadType: 'empty', isPlaylist: false, playlistInfo: null, tracks: [] };
  }

  const tralbum = JSON.parse(decodeHtmlEntities(attrMatch[1]));
  const artist = tralbum?.artist || 'Bandcamp Artist';
  const artworkId = tralbum?.art_id;
  const artworkUrl = artworkId ? `https://f4.bcbits.com/img/a${artworkId}_10.jpg` : null;
  const items = Array.isArray(tralbum?.trackinfo) ? tralbum.trackinfo : [];
  const baseOrigin = new URL(url).origin;

  const tracks = items
    .filter((item) => item?.file?.['mp3-128'])
    .map((item) =>
      makeTrack({
        identifier: String(item.track_id ?? item.id ?? item.title),
        title: item.title || tralbum?.current?.title || 'Bandcamp Track',
        author: item.artist || artist,
        duration: Math.round(Number(item.duration ?? 0) * 1000),
        isStream: false,
        uri: item.title_link ? new URL(item.title_link, baseOrigin).toString() : url,
        artworkUrl,
        sourceName: 'bandcamp',
        requester,
        userData: { directStreamUrl: item.file['mp3-128'] },
      }),
    );

  if (tracks.length === 0) {
    return { loadType: 'empty', isPlaylist: false, playlistInfo: null, tracks: [] };
  }

  const isAlbum = tracks.length > 1 || url.includes('/album/');
  return {
    loadType: isAlbum ? 'playlist' : 'track',
    isPlaylist: isAlbum,
    playlistInfo: isAlbum ? { name: tralbum?.current?.title || 'Bandcamp Album' } : null,
    tracks,
  };
}

async function searchBandcamp(term, requester) {
  const res = await fetch(
    `https://bandcamp.com/search?q=${encodeURIComponent(term)}&item_type=t`,
    { headers: { 'User-Agent': BROWSER_USER_AGENT } },
  );
  if (!res.ok) {
    return { loadType: 'empty', isPlaylist: false, playlistInfo: null, tracks: [] };
  }
  const html = await res.text();
  const urlMatches = [...html.matchAll(/href="(https:\/\/[^"]+\.bandcamp\.com\/track\/[^"?]+)"/g)];
  const uniqueUrls = [...new Set(urlMatches.map((m) => m[1]))].slice(0, 3);

  const tracks = [];
  for (const trackUrl of uniqueUrls) {
    try {
      const loaded = await loadBandcampUrl(trackUrl, requester);
      if (loaded.tracks.length > 0) {
        tracks.push(loaded.tracks[0]);
      }
    } catch {
      // Skip malformed entry
    }
  }

  return {
    loadType: tracks.length > 0 ? 'search' : 'empty',
    isPlaylist: false,
    playlistInfo: null,
    tracks,
  };
}

async function getSoundCloudClientId() {
  if (cachedSoundCloudClientId) return cachedSoundCloudClientId;
  const page = await fetch('https://soundcloud.com', {
    headers: { 'User-Agent': BROWSER_USER_AGENT },
  }).then((r) => r.text());

  const scriptUrls = [...page.matchAll(/src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g)]
    .map((m) => m[1])
    .slice(-5);

  for (const scriptUrl of scriptUrls.reverse()) {
    const js = await fetch(scriptUrl, {
      headers: { 'User-Agent': BROWSER_USER_AGENT },
    }).then((r) => r.text());
    const match = js.match(/client_id\s*:\s*"([a-zA-Z0-9]{20,40})"/);
    if (match) {
      cachedSoundCloudClientId = match[1];
      return cachedSoundCloudClientId;
    }
  }
  throw new AppError(
    'SoundCloud client ID could not be resolved right now. Try YouTube or Bandcamp instead.',
    { code: 'SOURCE_UNSUPPORTED' },
  );
}

function mapSoundCloudTrack(item, requester) {
  return makeTrack({
    identifier: String(item.id),
    title: item.title || 'SoundCloud Track',
    author: item.user?.username || 'SoundCloud Artist',
    duration: Number(item.duration ?? 0),
    isStream: false,
    uri: item.permalink_url,
    artworkUrl: item.artwork_url ? item.artwork_url.replace('-large.', '-t500x500.') : null,
    sourceName: 'soundcloud',
    requester,
  });
}

async function resolveSoundCloudStreamUrl(trackUrl) {
  const clientId = await getSoundCloudClientId();
  const resolveApi = `https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(trackUrl)}&client_id=${clientId}`;
  const res = await fetch(resolveApi, { headers: { 'User-Agent': BROWSER_USER_AGENT } });
  if (res.status === 401 || res.status === 403) {
    cachedSoundCloudClientId = null;
    throw new AppError('SoundCloud authorization expired; please try again.', {
      code: 'PLAYBACK_FAILED',
    });
  }
  if (!res.ok) {
    throw new AppError(`SoundCloud returned HTTP ${res.status}.`, { code: 'PLAYBACK_FAILED' });
  }
  const info = await res.json();
  const transcodings = info?.media?.transcodings ?? [];
  const progressive =
    transcodings.find((t) => t?.format?.protocol === 'progressive') ?? transcodings[0];
  if (!progressive?.url) {
    throw new AppError('No playable SoundCloud audio stream was returned.', {
      code: 'PLAYBACK_FAILED',
    });
  }
  const streamMeta = await fetch(`${progressive.url}?client_id=${clientId}`, {
    headers: { 'User-Agent': BROWSER_USER_AGENT },
  }).then((r) => r.json());
  if (!streamMeta?.url) {
    throw new AppError('Failed to resolve SoundCloud media stream URL.', {
      code: 'PLAYBACK_FAILED',
    });
  }
  return streamMeta.url;
}

async function searchOrLoadSoundCloud(queryOrUrl, requester) {
  const clientId = await getSoundCloudClientId();

  if (/^https?:\/\//i.test(queryOrUrl)) {
    const res = await fetch(
      `https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(queryOrUrl)}&client_id=${clientId}`,
      { headers: { 'User-Agent': BROWSER_USER_AGENT } },
    );
    if (!res.ok) {
      return { loadType: 'empty', isPlaylist: false, playlistInfo: null, tracks: [] };
    }
    const item = await res.json();
    if (item.kind === 'playlist' && Array.isArray(item.tracks)) {
      const tracks = item.tracks
        .filter((t) => t?.permalink_url)
        .map((t) => mapSoundCloudTrack(t, requester));
      return {
        loadType: tracks.length > 0 ? 'playlist' : 'empty',
        isPlaylist: true,
        playlistInfo: { name: item.title || 'SoundCloud Playlist' },
        tracks,
      };
    }
    if (item.kind === 'track') {
      return {
        loadType: 'track',
        isPlaylist: false,
        playlistInfo: null,
        tracks: [mapSoundCloudTrack(item, requester)],
      };
    }
    return { loadType: 'empty', isPlaylist: false, playlistInfo: null, tracks: [] };
  }

  const searchRes = await fetch(
    `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(queryOrUrl)}&client_id=${clientId}&limit=8`,
    { headers: { 'User-Agent': BROWSER_USER_AGENT } },
  );
  if (!searchRes.ok) {
    return { loadType: 'empty', isPlaylist: false, playlistInfo: null, tracks: [] };
  }
  const data = await searchRes.json();
  const tracks = (data?.collection ?? [])
    .filter((t) => t?.permalink_url)
    .map((t) => mapSoundCloudTrack(t, requester));

  return {
    loadType: tracks.length > 0 ? 'search' : 'empty',
    isPlaylist: false,
    playlistInfo: null,
    tracks,
  };
}

/**
 * Searches or resolves tracks across YouTube, YouTube Music, Bandcamp, SoundCloud, and Spotify mirrors.
 * @param {{ query: string, source?: string, requester?: unknown }} params
 */
export async function searchAudioTracks({ query, source = 'youtube', requester = null }) {
  const input = String(query ?? '').trim();
  if (!input) {
    return { loadType: 'empty', isPlaylist: false, playlistInfo: null, tracks: [] };
  }

  const prefixMatch = input.match(/^(ytsearch|ytmsearch|scsearch|bcsearch):(.*)$/i);
  if (prefixMatch) {
    const prefix = prefixMatch[1].toLowerCase();
    const term = prefixMatch[2].trim();
    if (prefix === 'ytsearch') return searchYouTube(term, 'youtube', requester);
    if (prefix === 'ytmsearch') return searchYouTube(term, 'youtubemusic', requester);
    if (prefix === 'scsearch') return searchOrLoadSoundCloud(term, requester);
    if (prefix === 'bcsearch') return searchBandcamp(term, requester);
  }

  if (/^https?:\/\//i.test(input)) {
    const host = new URL(input).hostname.toLowerCase();
    if (host.includes('open.spotify.com')) {
      return loadSpotifyUrl(input, requester);
    }
    if (host === 'music.youtube.com') {
      return loadYouTubeUrl(input, 'youtubemusic', requester);
    }
    if (host.includes('youtube.com') || host === 'youtu.be') {
      return loadYouTubeUrl(input, 'youtube', requester);
    }
    if (host.includes('bandcamp.com')) {
      return loadBandcampUrl(input, requester);
    }
    if (host.includes('soundcloud.com')) {
      return searchOrLoadSoundCloud(input, requester);
    }
  }

  if (source === 'youtubemusic') return searchYouTube(input, 'youtubemusic', requester);
  if (source === 'soundcloud') return searchOrLoadSoundCloud(input, requester);
  if (source === 'bandcamp') return searchBandcamp(input, requester);
  return searchYouTube(input, 'youtube', requester);
}

/**
 * Fetches an autoplay recommendation related to the current YouTube/YTMusic track.
 * @param {Record<string, any>} currentTrack
 * @param {Set<string>} excludeIdentifiers
 */
export async function getAutoplayRecommendation(currentTrack, excludeIdentifiers = new Set()) {
  const videoId = extractYouTubeVideoId(currentTrack?.uri) || currentTrack?.identifier;
  if (!videoId || String(videoId).includes('http')) {
    return null;
  }

  try {
    const yt = await getInnertube();
    const info = await yt.getInfo(videoId);
    const candidates = info?.watch_next_feed ?? [];
    for (const item of candidates) {
      const nextId = item?.id || item?.video_id;
      if (!nextId || excludeIdentifiers.has(nextId)) continue;
      const mapped = mapInnertubeSearchVideo(
        item,
        currentTrack?.sourceName || 'youtube',
        currentTrack?.requester ?? null,
      );
      if (mapped && !mapped.isStream) {
        return mapped;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Creates a Readable stream reading an HTTP audio URL in Range chunks
 * (prevents HTTP 403 throttling on YouTube iOS playback URLs).
 */
export function createRangeStream(url, contentLength = 0, headers = {}, chunkSize = 262_144) {
  let offset = 0;
  let closed = false;
  let activeController = null;

  return new Readable({
    async read() {
      if (closed) return;
      if (contentLength > 0 && offset >= contentLength) {
        this.push(null);
        return;
      }

      const end =
        contentLength > 0
          ? Math.min(offset + chunkSize - 1, contentLength - 1)
          : offset + chunkSize - 1;

      activeController = new AbortController();
      try {
        const res = await fetch(url, {
          headers: {
            ...headers,
            Range: `bytes=${offset}-${end}`,
          },
          signal: activeController.signal,
        });

        if (!res.ok && res.status !== 206) {
          this.destroy(new Error(`Audio CDN returned HTTP ${res.status}`));
          return;
        }

        const buf = Buffer.from(await res.arrayBuffer());
        if (closed) return;
        if (buf.length === 0) {
          this.push(null);
          return;
        }
        offset += buf.length;
        this.push(buf);
      } catch (error) {
        if (!closed && error?.name !== 'AbortError') {
          this.destroy(error);
        }
      } finally {
        activeController = null;
      }
    },
    destroy(err, cb) {
      closed = true;
      activeController?.abort();
      cb(err);
    },
  });
}

async function resolvePlayableInput(track, logger) {
  let target = track;

  if (track?.sourceName === 'spotify') {
    const mirrorQuery = track.userData?.mirrorQuery || `${track.title} ${track.author}`;
    const res = await searchYouTube(mirrorQuery, 'youtube', track.requester);
    if (!res.tracks.length) {
      throw new AppError(`Could not find a playable mirror for **${track.title}**.`, {
        code: 'NO_RESULTS',
      });
    }
    target = res.tracks[0];
  }

  if (target?.sourceName === 'bandcamp') {
    let directUrl = target.userData?.directStreamUrl;
    if (!directUrl && target.uri) {
      const reloaded = await loadBandcampUrl(target.uri, target.requester);
      directUrl = reloaded.tracks[0]?.userData?.directStreamUrl;
    }
    if (!directUrl) {
      throw new AppError('Could not extract a playable Bandcamp stream.', {
        code: 'PLAYBACK_FAILED',
      });
    }
    return {
      mode: 'ffmpeg-url',
      url: directUrl,
      headers: { 'User-Agent': BROWSER_USER_AGENT },
    };
  }

  if (target?.sourceName === 'soundcloud') {
    try {
      const streamUrl = await resolveSoundCloudStreamUrl(target.uri);
      return {
        mode: 'ffmpeg-url',
        url: streamUrl,
        headers: { 'User-Agent': BROWSER_USER_AGENT },
      };
    } catch (scErr) {
      const ytdlpBin = await resolveYtDlpBinary(logger);
      if (ytdlpBin && target.uri) {
        return { mode: 'ytdlp', bin: ytdlpBin, url: target.uri };
      }
      throw scErr;
    }
  }

  // YouTube / YouTube Music — prefer yt-dlp streaming (avoids YouTube's 1 MB unauthenticated iOS 403 cutoff)
  const videoId = extractYouTubeVideoId(target?.uri) || target?.identifier;
  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const ytdlpBin = await resolveYtDlpBinary(logger);
  if (ytdlpBin) {
    return { mode: 'ytdlp', bin: ytdlpBin, url: canonicalUrl };
  }

  // Emergency pure-JS fallback when standalone yt-dlp cannot be provisioned
  const yt = await getInnertube();
  const info = await yt.getBasicInfo(videoId, { client: 'IOS' });
  const fmt = info?.chooseFormat?.({ type: 'audio', quality: 'best' });
  if (!fmt?.url) {
    throw new AppError('Could not extract a playable YouTube audio stream.', {
      code: 'PLAYBACK_FAILED',
    });
  }

  return {
    mode: 'range-stream',
    url: fmt.url,
    headers: { 'User-Agent': IOS_USER_AGENT },
    contentLength: Number(fmt.content_length ?? 0),
  };
}

/**
 * Spawns FFmpeg to transcode a resolved track stream into raw PCM for @discordjs/voice
 * with support for seeking and validated audio filters.
 * @param {{
 *   track: Record<string, any>,
 *   seekMs?: number,
 *   filterPreset?: string,
 *   volume?: number,
 *   logger?: import('pino').Logger
 * }} params
 */
export async function createFfmpegAudioResource({
  track,
  seekMs = 0,
  filterPreset = 'reset',
  volume = 50,
  logger,
}) {
  if (!ffmpegStaticPath) {
    throw new AppError('FFmpeg binary is missing; audio playback is unavailable.', {
      code: 'AUDIO_UNAVAILABLE',
    });
  }

  const resolved = await resolvePlayableInput(track, logger);
  let inputStream = null;
  let ytdlpProc = null;

  const args = ['-v', 'error'];
  const seekSec = Math.max(0, Number(seekMs) || 0) / 1000;
  const usesStdin = resolved.mode === 'ytdlp' || resolved.mode === 'range-stream';

  if (usesStdin) {
    args.push('-i', 'pipe:0');
    if (seekSec > 0) {
      args.push('-ss', seekSec.toFixed(2));
    }
  } else {
    args.push('-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5');
    if (seekSec > 0) {
      args.push('-ss', seekSec.toFixed(2));
    }
    args.push('-i', resolved.url);
  }

  args.push('-vn');

  const filterExpr = FFMPEG_FILTERS[filterPreset];
  if (filterExpr) {
    args.push('-af', filterExpr);
  }

  args.push('-f', 's16le', '-ar', '48000', '-ac', '2', 'pipe:1');

  const ffmpeg = spawn(ffmpegStaticPath, args, {
    stdio: [usesStdin ? 'pipe' : 'ignore', 'pipe', 'pipe'],
  });

  if (resolved.mode === 'ytdlp') {
    ytdlpProc = spawn(
      resolved.bin,
      ['--no-playlist', '--no-warnings', '-q', '-f', 'bestaudio/best', '-o', '-', resolved.url],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );

    let ytdlpErr = '';
    ytdlpProc.stderr?.on('data', (chunk) => {
      if (ytdlpErr.length < 1024) ytdlpErr += chunk.toString();
    });
    ytdlpProc.stdout?.pipe(ffmpeg.stdin);
    ffmpeg.stdin?.on('error', () => {});
    ytdlpProc.on('error', (err) => {
      logger?.warn({ err, title: track?.title }, 'Upstream yt-dlp process failed');
      try {
        if (!ffmpeg.killed) ffmpeg.kill('SIGKILL');
      } catch {
        // Ignore cleanup errors
      }
    });
    ytdlpProc.on('close', (code) => {
      if (code && code !== 0) {
        logger?.warn(
          { code, stderr: ytdlpErr.trim(), title: track?.title },
          'Upstream yt-dlp exited with non-zero code',
        );
      }
    });
  } else if (resolved.mode === 'range-stream') {
    inputStream = createRangeStream(resolved.url, resolved.contentLength, resolved.headers);
    inputStream.pipe(ffmpeg.stdin);
    ffmpeg.stdin?.on('error', () => {});
    inputStream.on('error', (err) => {
      logger?.warn({ err, title: track?.title }, 'Upstream audio chunk stream error');
      try {
        if (!ffmpeg.killed) ffmpeg.kill('SIGKILL');
      } catch {
        // Ignore if already exited
      }
    });
  }

  let stderrBuf = '';
  ffmpeg.stderr?.on('data', (chunk) => {
    if (stderrBuf.length < 1024) {
      stderrBuf += chunk.toString();
    }
  });

  ffmpeg.on('close', (code) => {
    if (code && code !== 0 && code !== 255) {
      logger?.debug({ code, stderr: stderrBuf.trim(), title: track?.title }, 'FFmpeg exited');
    }
  });

  const resource = createAudioResource(ffmpeg.stdout, {
    inputType: StreamType.Raw,
    inlineVolume: true,
  });

  const safeVol = Math.max(0, Math.min(100, Number(volume) || 50)) / 100;
  resource.volume?.setVolume(safeVol);

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    try {
      inputStream?.destroy();
    } catch {
      // Ignore cleanup errors
    }
    try {
      if (ytdlpProc && !ytdlpProc.killed) {
        ytdlpProc.kill('SIGKILL');
      }
    } catch {
      // Ignore cleanup errors
    }
    try {
      if (!ffmpeg.killed) {
        ffmpeg.kill('SIGKILL');
      }
    } catch {
      // Ignore cleanup errors
    }
  };

  return { resource, cleanup };
}
