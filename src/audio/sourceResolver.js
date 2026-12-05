import { AppError } from '../utils/errors.js';

export const SOURCE_CAPABILITIES = Object.freeze({
  youtube: Object.freeze({
    id: 'youtube',
    label: 'YouTube',
    capabilityType: 'direct',
    searchPrefix: 'ytsearch',
    search: true,
    loadTrack: true,
    loadPlaylist: true,
    directPlayback: true,
    metadataOnly: false,
    mirrorPlayback: false,
    requiresCredentials: false,
    requiresCookies: false,
    hosts: Object.freeze(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']),
    aliases: Object.freeze(['yt', 'youtube']),
  }),
  youtubemusic: Object.freeze({
    id: 'youtubemusic',
    label: 'YouTube Music',
    capabilityType: 'direct',
    searchPrefix: 'ytmsearch',
    search: true,
    loadTrack: true,
    loadPlaylist: true,
    directPlayback: true,
    metadataOnly: false,
    mirrorPlayback: false,
    requiresCredentials: false,
    requiresCookies: false,
    hosts: Object.freeze(['music.youtube.com']),
    aliases: Object.freeze(['ytm', 'ytmusic', 'youtubemusic']),
  }),
  soundcloud: Object.freeze({
    id: 'soundcloud',
    label: 'SoundCloud',
    capabilityType: 'direct',
    searchPrefix: 'scsearch',
    search: true,
    loadTrack: true,
    loadPlaylist: true,
    directPlayback: true,
    metadataOnly: false,
    mirrorPlayback: false,
    requiresCredentials: false,
    requiresCookies: false,
    hosts: Object.freeze([
      'soundcloud.com',
      'www.soundcloud.com',
      'm.soundcloud.com',
      'on.soundcloud.com',
    ]),
    aliases: Object.freeze(['sc', 'soundcloud']),
  }),
  bandcamp: Object.freeze({
    id: 'bandcamp',
    label: 'Bandcamp',
    capabilityType: 'direct',
    searchPrefix: 'bcsearch',
    search: true,
    loadTrack: true,
    loadPlaylist: true,
    directPlayback: true,
    metadataOnly: false,
    mirrorPlayback: false,
    requiresCredentials: false,
    requiresCookies: false,
    hosts: Object.freeze(['bandcamp.com', 'www.bandcamp.com']),
    hostPattern: /(?:^|\.)bandcamp\.com$/i,
    aliases: Object.freeze(['bc', 'bandcamp']),
  }),
  spotify: Object.freeze({
    id: 'spotify',
    label: 'Spotify (Mirror Match)',
    capabilityType: 'mirror',
    search: false,
    loadTrack: true,
    loadPlaylist: true,
    directPlayback: false,
    metadataOnly: false,
    mirrorPlayback: true,
    requiresCredentials: false,
    requiresCookies: false,
    hosts: Object.freeze(['open.spotify.com']),
    aliases: Object.freeze(['sp', 'spotify']),
  }),
});

export const DISABLED_SOURCE_REASONS = Object.freeze([
  {
    name: 'Apple Music',
    hosts: ['music.apple.com'],
    reason: 'Disabled: requires a configured Apple Music mediaApiToken in NodeLink.',
  },
  {
    name: 'Deezer',
    hosts: ['deezer.com', 'www.deezer.com', 'link.deezer.com'],
    reason: 'Disabled: requires provider ARL/decryption configuration and policy verification.',
  },
  {
    name: 'Tidal',
    hosts: ['tidal.com', 'listen.tidal.com'],
    reason: 'Disabled: requires a configured Tidal API token in NodeLink.',
  },
  {
    name: 'Qobuz',
    hosts: ['qobuz.com', 'play.qobuz.com', 'open.qobuz.com'],
    reason: 'Disabled: requires a configured Qobuz user token in NodeLink.',
  },
]);

const SOURCE_LABELS = Object.freeze({
  youtube: 'YouTube',
  youtubemusic: 'YouTube Music',
  ytmusic: 'YouTube Music',
  ytsearch: 'YouTube',
  ytmsearch: 'YouTube Music',
  soundcloud: 'SoundCloud',
  scsearch: 'SoundCloud',
  bandcamp: 'Bandcamp',
  bcsearch: 'Bandcamp',
  spotify: 'Spotify (Mirror Match)',
});

/**
 * Resolves a short prefix alias (e.g. "sc", "ytm", "bc") to a capability entry.
 * @param {string} alias
 */
export function findSourceByAlias(alias) {
  const normalized = String(alias || '').trim().toLowerCase();
  for (const cap of Object.values(SOURCE_CAPABILITIES)) {
    if (cap.aliases.includes(normalized)) {
      return cap;
    }
  }
  return null;
}

/**
 * Returns an accurate human-readable label for a track's source integration.
 * Mirror sources are explicitly labeled so direct streaming is never misrepresented.
 * @param {string | null | undefined} sourceName
 * @returns {string}
 */
export function formatSourceLabel(sourceName) {
  if (!sourceName) return 'Unknown Source';
  const normalized = String(sourceName).toLowerCase();
  return SOURCE_LABELS[normalized] ?? sourceName;
}

/**
 * Extracts optional "<source>: <query>" prefix when the user explicitly selects an enabled search source.
 * @param {string} query
 * @param {string} fallbackSource
 */
function extractExplicitSearchSource(query, fallbackSource) {
  const match = query.match(/^([a-z0-9]+):\s*(.+)$/i);
  if (!match) {
    return { sourceId: fallbackSource, cleanQuery: query };
  }

  const prefixToken = match[1].toLowerCase();
  const rest = match[2].trim();

  if (prefixToken === 'http' || prefixToken === 'https' || rest.startsWith('//')) {
    return { sourceId: fallbackSource, cleanQuery: query };
  }

  const cap = findSourceByAlias(prefixToken);
  if (cap) {
    if (!cap.search) {
      throw new AppError(
        `${cap.label} only supports direct link resolution, not text search. Paste an \`open.spotify.com\` link or search with \`yt:\`, \`ytm:\`, \`sc:\`, or \`bc:\`.`,
        { code: 'SOURCE_SEARCH_UNSUPPORTED' },
      );
    }
    return { sourceId: cap.id, cleanQuery: rest };
  }

  throw new AppError(
    `Unsupported source prefix \`${prefixToken}:\`. Supported search prefixes: \`yt:\`, \`ytm:\`, \`sc:\`, \`bc:\`.`,
    { code: 'UNSUPPORTED_PREFIX' },
  );
}

/**
 * Validates and classifies a user query or URL against enabled sources and capabilities.
 * Rejects unsafe schemes (file:, javascript:, etc.) and unsupported/disabled hosts cleanly.
 * @param {string} rawQuery
 * @param {string} [requestedSource]
 * @returns {{
 *   kind: 'url' | 'search',
 *   query: string,
 *   source: string,
 *   capability: (typeof SOURCE_CAPABILITIES)[keyof typeof SOURCE_CAPABILITIES]
 * }}
 */
export function validateAndClassifyQuery(rawQuery, requestedSource = 'youtube') {
  if (typeof rawQuery !== 'string' || !rawQuery.trim()) {
    throw new AppError('Provide a song name or supported link to play.', {
      code: 'EMPTY_QUERY',
    });
  }

  const trimmed = rawQuery.trim();
  if (trimmed.length > 500) {
    throw new AppError('Your search query or URL is too long (max 500 characters).', {
      code: 'QUERY_TOO_LONG',
    });
  }

  const defaultCap = SOURCE_CAPABILITIES[requestedSource];
  if (!defaultCap || !defaultCap.search) {
    throw new AppError(`Source \`${requestedSource}\` is not enabled for search.`, {
      code: 'UNSUPPORTED_SOURCE',
    });
  }

  const looksLikeUrl =
    /^https?:\/\//i.test(trimmed) ||
    /^(?:file|javascript|data|ftp|mailto):/i.test(trimmed) ||
    /^www\./i.test(trimmed);

  if (!looksLikeUrl) {
    const { sourceId, cleanQuery } = extractExplicitSearchSource(trimmed, requestedSource);
    const cap = SOURCE_CAPABILITIES[sourceId];
    return { kind: 'search', query: cleanQuery, source: cap.id, capability: cap };
  }

  let parsed;
  try {
    parsed = new URL(trimmed.startsWith('www.') ? `https://${trimmed}` : trimmed);
  } catch {
    throw new AppError('That URL looks malformed. Please provide a valid link or song name.', {
      code: 'INVALID_URL',
    });
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AppError('Only `http://` and `https://` links are supported.', {
      code: 'UNSUPPORTED_SCHEME',
    });
  }

  const hostname = parsed.hostname.toLowerCase();

  for (const disabled of DISABLED_SOURCE_REASONS) {
    if (disabled.hosts.includes(hostname)) {
      throw new AppError(`${disabled.name} links are not enabled. ${disabled.reason}`, {
        code: 'DISABLED_SOURCE',
      });
    }
  }

  for (const cap of Object.values(SOURCE_CAPABILITIES)) {
    if (cap.hosts?.includes(hostname) || cap.hostPattern?.test(hostname)) {
      return { kind: 'url', query: parsed.toString(), source: cap.id, capability: cap };
    }
  }

  throw new AppError(
    `Unsupported link host (\`${hostname}\`). Supported links: YouTube, YouTube Music, SoundCloud, Bandcamp, and Spotify (mirror match).`,
    { code: 'UNSUPPORTED_HOST' },
  );
}

/**
 * Translates Moonlink/NodeLink search results or errors into safe user-facing AppErrors.
 * Never exposes tokens, cookies, signed URLs, or stack traces.
 * @param {unknown} error
 * @returns {AppError}
 */
export function translateSourceError(error) {
  if (error instanceof AppError) return error;

  const rawMsg =
    typeof error === 'string'
      ? error
      : error && typeof error === 'object' && 'message' in error
        ? String(error.message ?? '')
        : '';
  const msg = rawMsg.toLowerCase();

  if (msg.includes('no available nodes') || msg.includes('econnrefused') || msg.includes('socket')) {
    return new AppError('Audio server is temporarily unavailable. Please try again shortly.', {
      code: 'AUDIO_NODE_UNAVAILABLE',
      cause: error,
    });
  }
  if (msg.includes('nodelink-only feature')) {
    return new AppError('That source requires NodeLink metadata to be ready. Try again in a moment.', {
      code: 'NODELINK_NOT_DETECTED',
      cause: error,
    });
  }
  if (msg.includes('429') || msg.includes('rate limit') || msg.includes('too many requests')) {
    return new AppError('The music provider is temporarily rate-limiting requests. Please wait a moment and try again.', {
      code: 'SOURCE_RATE_LIMITED',
      cause: error,
    });
  }
  if (msg.includes('private') || msg.includes('unavailable') || msg.includes('age') || msg.includes('geo') || msg.includes('copyright')) {
    return new AppError('That track or playlist is private, region-restricted, or unavailable.', {
      code: 'TRACK_UNAVAILABLE',
      cause: error,
    });
  }
  if (msg.includes('playlist')) {
    return new AppError('Unable to load that playlist. Make sure it is public and valid.', {
      code: 'PLAYLIST_UNAVAILABLE',
      cause: error,
    });
  }

  return new AppError('Could not load audio from the music source right now. Please try another query.', {
    code: 'SOURCE_ERROR',
    cause: error,
  });
}

/**
 * Validates a SearchResult returned by Moonlink and throws an AppError if empty or errored.
 * @param {import('moonlink.js').SearchResult} result
 * @param {boolean} isUrl
 */
export function assertValidSearchResult(result, isUrl = false) {
  if (!result || result.isError || result.loadType === 'error') {
    throw translateSourceError(result?.exception?.message ?? 'Track load error');
  }
  if (result.isEmpty || result.loadType === 'empty' || !result.tracks?.length) {
    throw new AppError(
      isUrl
        ? 'No playable tracks were found at that URL.'
        : 'No matching tracks were found for your search.',
      { code: 'NO_RESULTS' },
    );
  }
}
