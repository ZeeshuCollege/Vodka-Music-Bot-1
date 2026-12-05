import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Collection } from 'discord.js';
import {
  SOURCE_CAPABILITIES,
  assertValidSearchResult,
  formatSourceLabel,
  translateSourceError,
  validateAndClassifyQuery,
} from '../../src/audio/sourceResolver.js';
import { loadCommands } from '../../src/commands/index.js';
import { AppError } from '../../src/utils/errors.js';

describe('source resolver and error translation', () => {
  it('classifies text search, explicit prefixes, and supported URLs accurately', () => {
    const ytSearch = validateAndClassifyQuery('lofi beats');
    assert.equal(ytSearch.kind, 'search');
    assert.equal(ytSearch.source, 'youtube');
    assert.equal(ytSearch.query, 'lofi beats');

    const scSearch = validateAndClassifyQuery('sc: chillhop');
    assert.equal(scSearch.kind, 'search');
    assert.equal(scSearch.source, 'soundcloud');
    assert.equal(scSearch.query, 'chillhop');

    const bcSearch = validateAndClassifyQuery('bc: synthwave');
    assert.equal(bcSearch.kind, 'search');
    assert.equal(bcSearch.source, 'bandcamp');
    assert.equal(bcSearch.query, 'synthwave');

    const ytUrl = validateAndClassifyQuery('https://youtu.be/dQw4w9WgXcQ');
    assert.equal(ytUrl.kind, 'url');
    assert.equal(ytUrl.source, 'youtube');

    const ytmUrl = validateAndClassifyQuery('https://music.youtube.com/watch?v=abc123');
    assert.equal(ytmUrl.kind, 'url');
    assert.equal(ytmUrl.source, 'youtubemusic');

    const scUrl = validateAndClassifyQuery('https://soundcloud.com/artist/track');
    assert.equal(scUrl.kind, 'url');
    assert.equal(scUrl.source, 'soundcloud');

    const bcUrl = validateAndClassifyQuery('https://artist.bandcamp.com/track/song');
    assert.equal(bcUrl.kind, 'url');
    assert.equal(bcUrl.source, 'bandcamp');

    const spUrl = validateAndClassifyQuery('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT');
    assert.equal(spUrl.kind, 'url');
    assert.equal(spUrl.source, 'spotify');
    assert.equal(spUrl.capability.directPlayback, false);
    assert.equal(spUrl.capability.mirrorPlayback, true);
  });

  it('rejects empty, oversized, unsafe scheme, raw/unsupported prefix, and disabled hosts', () => {
    assert.throws(() => validateAndClassifyQuery('   '), AppError);
    assert.throws(() => validateAndClassifyQuery('a'.repeat(501)), AppError);
    assert.throws(() => validateAndClassifyQuery('file:///etc/passwd'), AppError);
    assert.throws(() => validateAndClassifyQuery('javascript:alert(1)'), AppError);
    assert.throws(() => validateAndClassifyQuery('scsearch:test'), AppError);
    assert.throws(() => validateAndClassifyQuery('local:song.mp3'), AppError);
    assert.throws(() => validateAndClassifyQuery('sp: never gonna give you up'), /direct link resolution/i);
    assert.throws(() => validateAndClassifyQuery('https://music.apple.com/us/album/123'), /not enabled/i);
    assert.throws(() => validateAndClassifyQuery('https://www.deezer.com/track/123'), /not enabled/i);
    assert.throws(() => validateAndClassifyQuery('https://example.com/song.mp3'), AppError);
  });

  it('translates provider and node errors into safe AppErrors', () => {
    assert.match(translateSourceError(new Error('429 Too Many Requests')).userMessage, /rate-limiting/i);
    assert.match(translateSourceError(new Error('Video unavailable or private')).userMessage, /unavailable/i);
    assert.match(translateSourceError(new Error('No available nodes')).userMessage, /unavailable/i);

    assert.throws(
      () => assertValidSearchResult({ loadType: 'empty', isEmpty: true, tracks: [] }, false),
      /No matching tracks/,
    );
    assert.throws(
      () =>
        assertValidSearchResult(
          { loadType: 'error', isError: true, exception: { message: 'private video' } },
          true,
        ),
      AppError,
    );
  });

  it('labels direct and mirror sources accurately without misrepresenting streaming', () => {
    assert.equal(formatSourceLabel('youtube'), 'YouTube');
    assert.equal(formatSourceLabel('ytmusic'), 'YouTube Music');
    assert.equal(formatSourceLabel('youtubemusic'), 'YouTube Music');
    assert.equal(formatSourceLabel('soundcloud'), 'SoundCloud');
    assert.equal(formatSourceLabel('bandcamp'), 'Bandcamp');
    assert.equal(formatSourceLabel('spotify'), 'Spotify (Mirror Match)');
    assert.equal(SOURCE_CAPABILITIES.spotify.directPlayback, false);
  });

  it('loads ,nowplaying and ,sources commands', async () => {
    const client = { commands: new Collection(), aliases: new Collection() };
    const loaded = await loadCommands(client);
    assert.equal(loaded.includes('nowplaying'), true);
    assert.equal(loaded.includes('sources'), true);
    assert.equal(client.aliases.get('providers'), 'sources');
  });
});
