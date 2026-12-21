'use strict';

const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const jiosaavn = require('./jiosaavn');
const providers = [
  require('./providers/jiosaavn'),
  require('./providers/ytmusic'),
  require('./providers/deezer'),
];
const { primaryArtist } = require('./providers/normalize');
const execFileAsync = promisify(execFile);

const PROVIDER_TIMEOUT_MS = 3000;
const HOME_CACHE_TTL_MS = 15 * 60_000;
const TRACK_CACHE_TTL_MS = 60 * 60_000;
const homeCache = { expiresAt: 0, value: null };
const trackCache = new Map();
const providerByName = new Map(providers.map((provider) => [provider.name, provider]));
const PENALTY_PATTERN = /\b(breakcore|sped\s*up|slowed|reverb|nightcore|8d|lofi|lo-fi|mashup|karaoke|tribute|ringtone|instrumental|cover|remix|bootleg|flip|edit|demo|parody|dj\s+mix|status|whatsapp)\b/gi;
const NON_ORIGINAL_VERSION_KEYWORDS = [
  'karaoke',
  'instrumental',
  'cover',
  'tribute',
  'made famous by',
  'in the style of',
  'lofi',
  'lo-fi',
  '8d',
  'slowed',
  'reverb',
  'ringtone',
  'bgm',
  'backing track',
  'acapella',
  'acoustic',
  'remix',
  'reprise',
  'piano version',
  'guitar version',
  'live',
  'unplugged',
];

function enabledProviders() {
  const configured = process.env.CATALOG_PROVIDERS;
  if (!configured) return providers;
  const enabled = new Set(configured.split(',').map((name) => name.trim()).filter(Boolean));
  return providers.filter((provider) => enabled.has(provider.name));
}

async function callProvider(provider, method, ...args) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`${provider.name} ${method} timed out after 3 seconds`));
    }, PROVIDER_TIMEOUT_MS);
  });
  try {
    return await Promise.race([
      provider[method](...args, { signal: controller.signal }),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function rememberTracks(tracks) {
  const expiresAt = Date.now() + TRACK_CACHE_TTL_MS;
  for (const track of tracks) {
    const entry = { track, expiresAt };
    trackCache.set(track.id, entry);
    const providerMatch = /^(ytmusic|deezer)_{1,2}(.+)$/.exec(track.id || '');
    if (providerMatch) {
      trackCache.set(`${providerMatch[1]}__${providerMatch[2]}`, entry);
      trackCache.set(`${providerMatch[1]}_${providerMatch[2]}`, entry);
    }
  }
  for (const [id, entry] of trackCache) {
    if (entry.expiresAt <= Date.now()) trackCache.delete(id);
  }
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function containsPhrase(text, phrase) {
  const words = normalizeText(text).split(' ').filter(Boolean);
  const phraseWords = normalizeText(phrase).split(' ').filter(Boolean);
  return phraseWords.length > 0
    && words.some((_, index) => phraseWords.every((word, offset) => words[index + offset] === word));
}

function isNonOriginalVersion(item, requestedTitle) {
  const album = typeof item.album === 'string' ? item.album : item.album?.title;
  const candidateText = [itemTitle(item), album, item.subtitle].filter(Boolean).join(' ');
  return NON_ORIGINAL_VERSION_KEYWORDS.some((keyword) => (
    containsPhrase(candidateText, keyword) && !containsPhrase(requestedTitle, keyword)
  ));
}

function artistsMatch(expectedArtist, actualArtist) {
  const expectedTokens = new Set(normalizeText(primaryArtist(expectedArtist))
    .split(' ')
    .filter((token) => token.length >= 2 && token !== 'the' && token !== 'and'));
  const actualTokens = new Set(normalizeText(primaryArtist(actualArtist))
    .split(' ')
    .filter((token) => token.length >= 2 && token !== 'the' && token !== 'and'));
  return expectedTokens.size > 0
    && expectedTokens.size === actualTokens.size
    && [...expectedTokens].every((token) => actualTokens.has(token));
}

// ── Track-title cleanup for fallback lookups ──────────────────────────────────────
/**
 * Strip parenthetical/bracketed suffixes, quotes, colons and collapse whitespace
 * from a track title for fallback catalog lookups.
 * Examples:
 *   'FA FA FA (From "O.M: Operation Mole")'          → 'FA FA FA'
 *   "Don't Stop (Audio)"                              → 'Don't Stop'
 *   'Song: Title (Remix)'                             → 'Song Title'
 *   'Album Track (Live)'                              → 'Album Track'
 */
function cleanTrackTitle(title) {
  if (!title) return '';
  let cleaned = String(title);
  // Remove bracketed content [like this]
  cleaned = cleaned.replace(/\[[^\]]*\]/g, '');
  // Remove parenthetical content (like this) — but keep outermost if truly standalone
  cleaned = cleaned.replace(/\([^)]*\)/g, '');
  // Remove trailing subtitle-like phrases after hyphen: " - Original Motion Picture Soundtrack"
  cleaned = cleaned.replace(/-\s*(?:Original\s+Motion\s+Picture\s+Soundtrack|Remaster|Live|Radio|Edit|Remix|Version|Audio|HD|Explicit)?\s*$/i, '');
  // Remove everything after colon (often used as "Title: Subtitle")
  const colonIdx = cleaned.indexOf(':');
  if (colonIdx > 0) cleaned = cleaned.substring(0, colonIdx);
  // Remove quotes
  cleaned = cleaned.replace(/['"]/g, '');
  // Collapse whitespace and trim
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  return cleaned;
}

function itemTitle(item) {
  return String(item.title || item.name || item.trackName || '');
}

function itemArtist(item, kind) {
  if (kind === 'artist') return itemTitle(item);
  return primaryArtist(item.primaryArtist || item.artist || item.primaryArtists || item.artistName || '')
    .replace(/\s+-\s+topic$/i, '');
}

function itemIdentity(item, kind) {
  const title = normalizeText(itemTitle(item));
  if (kind === 'song') return `${title}|${normalizeText(itemArtist(item, kind))}`;
  if (kind === 'artist' || kind === 'playlist') return title;
  return `${title}|${normalizeText(itemArtist(item, kind))}`;
}

function itemYear(item) {
  return Number(item.year || item.release_date?.slice?.(0, 4) || 0) || 0;
}

function itemPopularity(item) {
  return Number(
    item.playCount || item.nb_fan || item.followers || item.followerCount || item.follower_count || 0,
  ) || 0;
}

function itemArtwork(item) {
  return item.artworkUrl || item.artwork || item.coverArt || item.thumbnail || item.image || item.favicon || '';
}

function penaltyTerms(value) {
  return [...String(value || '').matchAll(new RegExp(PENALTY_PATTERN.source, 'gi'))]
    .map(([term]) => normalizeText(term).replace(/\s+/g, ''));
}

function isPenalized(item, query) {
  const itemTerms = penaltyTerms([
    itemTitle(item),
    typeof item.album === 'string' ? item.album : item.album?.title,
    item.subtitle,
  ].filter(Boolean).join(' '));
  if (!itemTerms.length) return false;
  const requestedTerms = new Set(penaltyTerms(query));
  return itemTerms.some((term) => !requestedTerms.has(term));
}

function titleHasTags(title) {
  return /(?:\([^)]*\)|\[[^\]]*\])/.test(title);
}

function properCased(title) {
  return /\p{Lu}/u.test(title);
}

function rankScore(item, kind, query, hasProperCasedVariant) {
  const title = itemTitle(item);
  const normalizedTitle = normalizeText(title);
  const normalizedQuery = normalizeText(query);
  const normalizedArtist = normalizeText(itemArtist(item, kind));
  const popularity = itemPopularity(item);
  const source = item.source || (/^(jiosaavn|deezer|ytmusic)__/.exec(item.id || '') || [])[1] || '';
  let score = 0;

  if (normalizedQuery && normalizedTitle === normalizedQuery) score += 80;
  if (!titleHasTags(title)) score += 40;
  if (normalizedQuery && normalizedArtist === normalizedQuery) score += 60;
  score += Math.log10(popularity + 1) * 25;

  if ((source === 'jiosaavn' || source === 'deezer')) score += 2;
  if (normalizedQuery && normalizeText(item.album?.title || item.album) === normalizedQuery) score += 2;
  if (itemArtwork(item)) score += 1;
  if (Number(item.duration) > 0) score += 1;

  if (hasProperCasedVariant && title && title === title.toLocaleLowerCase() && /[\p{Ll}]/u.test(title)) {
    score -= 50;
  }
  if (['song', 'album', 'playlist'].includes(kind) && isPenalized(item, query)) score -= 120;
  return score;
}

function compareRanked(a, b) {
  const scoreDifference = b.score - a.score;
  if (Math.abs(scoreDifference) > 5) return scoreDifference;
  const yearDifference = itemYear(b.item) - itemYear(a.item);
  if (yearDifference) return yearDifference;
  if (scoreDifference) return scoreDifference;
  return itemPopularity(b.item) - itemPopularity(a.item);
}

function rankEntries(entries, query = '') {
  const properGroups = new Set(entries
    .filter(({ item }) => properCased(itemTitle(item)))
    .map(({ item, kind }) => `${kind}|${itemIdentity(item, kind)}`));
  return entries
    .map(({ item, kind }) => ({
      item,
      kind,
      score: rankScore(item, kind, query, properGroups.has(`${kind}|${itemIdentity(item, kind)}`)),
    }))
    .sort(compareRanked);
}

function rankItems(items, kind, query = '', deduplicate = false) {
  const ranked = rankEntries(items.map((item) => ({ item, kind })), query);
  if (!deduplicate) return ranked.map(({ item }) => item);
  const bestByKey = new Map();
  for (const entry of ranked) {
    const key = itemIdentity(entry.item, kind);
    if (!key) continue;
    const previous = bestByKey.get(key);
    if (!previous || compareRanked(entry, previous) < 0) bestByKey.set(key, entry);
  }
  return [...bestByKey.values()].sort(compareRanked).map(({ item }) => item);
}

function mergeTracks(results, query) {
  const tracks = rankItems(results.flatMap((result) => result.tracks || []), 'song', query, true);
  rememberTracks(tracks);
  return tracks;
}

function mergeEntities(results, key, kind, query = '') {
  return rankItems(results.flatMap((result) => result[key] || []), kind, query, true);
}

function legacyTrack(track, legacy) {
  if (legacy) return legacy;
  const artist = track.artist || 'Unknown Artist';
  return {
    id: track.id,
    title: track.title,
    artist,
    primaryArtist: primaryArtist(artist),
    artistId: '',
    album: track.album,
    albumId: '',
    duration: track.duration,
    language: '',
    genre: '',
    mood: '',
    coverArt: track.artworkUrl,
    audioUrl: '',
    videoId: track.id,
    thumbnail: track.artworkUrl,
  };
}

function legacyAlbum(album, legacy) {
  if (legacy) return legacy;
  return {
    id: album.id,
    title: album.title,
    subtitle: '',
    year: album.year,
    artwork: album.artworkUrl,
    primaryArtists: album.artist,
    primaryArtistId: '',
    songCount: 0,
    songs: [],
  };
}

function legacyArtist(artist, legacy) {
  if (legacy) return legacy;
  return {
    id: artist.id,
    name: artist.title,
    image: artist.artworkUrl,
    followerCount: artist.playCount,
    bio: '',
    topSongs: [],
    topAlbums: [],
    singles: [],
  };
}

function legacyMaps(result) {
  return {
    tracks: new Map((result.legacyTracks || []).map((item) => [String(item.id), item])),
    albums: new Map((result.legacyAlbums || []).map((item) => [String(item.id), item])),
    artists: new Map((result.legacyArtists || []).map((item) => [String(item.id), item])),
  };
}

async function searchAll(query) {
  if (typeof query !== 'string' || !query.trim()) throw new TypeError('Search query must not be empty');
  const settled = await Promise.allSettled(
    enabledProviders().map((provider) => callProvider(provider, 'search', query.trim())),
  );
  const results = settled.filter((result) => result.status === 'fulfilled').map((result) => result.value);
  if (!results.length) {
    throw new AggregateError(settled.map((result) => result.reason), 'All catalog providers failed');
  }

  const maps = settled
    .filter((result) => result.status === 'fulfilled')
    .map((result) => legacyMaps(result.value));
  const metadata = new Map();
  const legacyTrackById = new Map();
  const legacyAlbumById = new Map();
  const legacyArtistById = new Map();
  for (const [index, result] of results.entries()) {
    for (const [id, value] of maps[index].tracks) legacyTrackById.set(id, value);
    for (const [id, value] of maps[index].albums) legacyAlbumById.set(id, value);
    for (const [id, value] of maps[index].artists) legacyArtistById.set(id, value);
    for (const track of result.tracks || []) metadata.set(track.id, track);
  }
  rememberTracks([...metadata.values()]);
  const rankedTracks = mergeTracks(results, query.trim());
  const rankedAlbums = mergeEntities(results, 'albums', 'album', query.trim());
  const rankedArtists = mergeEntities(results, 'artists', 'artist', query.trim());
  const rankedPlaylists = rankItems(results.flatMap((result) => result.playlists || []), 'playlist', query.trim());
  const tracks = rankedTracks.slice(0, 50)
    .map((track) => legacyTrack(track, legacyTrackById.get(track.id)));
  const albums = rankedAlbums.slice(0, 20)
    .map((album) => legacyAlbum(album, legacyAlbumById.get(album.id)));
  const artists = rankedArtists.slice(0, 20)
    .map((artist) => legacyArtist(artist, legacyArtistById.get(artist.id)));
  const playlists = rankedPlaylists.slice(0, 20);
  const topResult = rankEntries([
    ...rankedTracks.map((item) => ({ item, kind: 'song' })),
    ...rankedAlbums.map((item) => ({ item, kind: 'album' })),
    ...rankedArtists.map((item) => ({ item, kind: 'artist' })),
  ], query.trim()).find(({ item }) => !isPenalized(item, query.trim()));
  const topQuery = topResult
    ? {
      ...(topResult.kind === 'song'
        ? legacyTrack(topResult.item, legacyTrackById.get(topResult.item.id))
        : topResult.kind === 'album'
          ? legacyAlbum(topResult.item, legacyAlbumById.get(topResult.item.id))
          : legacyArtist(topResult.item, legacyArtistById.get(topResult.item.id))),
      type: topResult.kind,
    }
    : null;
  return { topQuery, songs: tracks, albums, artists, playlists };
}

async function getHomeFeed() {
  if (homeCache.value && homeCache.expiresAt > Date.now()) return homeCache.value;
  const settled = await Promise.allSettled(
    enabledProviders().map((provider) => callProvider(provider, 'home')),
  );
  const results = settled.filter((result) => result.status === 'fulfilled').map((result) => result.value);
  if (!results.length) {
    throw new AggregateError(settled.map((result) => result.reason), 'All home providers failed');
  }

  const legacyAlbumById = new Map();
  for (const result of results) {
    for (const album of result.legacyAlbums || []) legacyAlbumById.set(String(album.id), album);
    rememberTracks(result.tracks || []);
  }
  const feed = {
    newReleases: mergeEntities(results, 'newReleases', 'album').slice(0, 12)
      .map((album) => legacyAlbum(album, legacyAlbumById.get(album.id))),
    trendingAlbums: mergeEntities(results, 'trendingAlbums', 'album').slice(0, 12)
      .map((album) => legacyAlbum(album, legacyAlbumById.get(album.id))),
    topCharts: rankItems(results.flatMap((result) => result.topCharts || []), 'playlist').slice(0, 10),
    curatedPlaylists: rankItems(
      results.flatMap((result) => result.curatedPlaylists || []), 'playlist',
    ).slice(0, 12),
  };
  homeCache.value = feed;
  homeCache.expiresAt = Date.now() + HOME_CACHE_TTL_MS;
  return feed;
}

function parseProviderId(id) {
  const match = /^(ytmusic|deezer)_{1,2}(.+)$/.exec(id);
  return match ? { source: match[1], providerId: match[2] } : null;
}

async function getAlbumById(id) {
  const parsed = parseProviderId(id);
  const provider = parsed && providerByName.get(parsed.source);
  if (provider?.getAlbum) {
    const album = await provider.getAlbum(parsed.providerId);
    if (Array.isArray(album.songs) && album.songs.some((track) => track.source)) {
      rememberTracks(album.songs);
      return { ...album, songs: album.songs.map((track) => legacyTrack(track)) };
    }
    return album;
  }
  return jiosaavn.getAlbumById(id);
}

async function getArtistById(id) {
  const parsed = parseProviderId(id);
  const provider = parsed && providerByName.get(parsed.source);
  const artist = provider?.getArtist
    ? await provider.getArtist(parsed.providerId)
    : await jiosaavn.getArtistById(id);
  artist.topSongs = rankItems(artist.topSongs || [], 'song', '', true);
  artist.topAlbums = rankItems(artist.topAlbums || [], 'album', '', true);
  artist.singles = rankItems(artist.singles || [], 'album', '', true);
  return artist;
}

async function getPlaylistById(id) {
  const parsed = parseProviderId(id);
  const provider = parsed && providerByName.get(parsed.source);
  if (provider?.getPlaylist) {
    const playlist = await provider.getPlaylist(parsed.providerId);
    if (Array.isArray(playlist.songs) && playlist.songs.some((track) => track.source)) {
      rememberTracks(playlist.songs);
      return { ...playlist, songs: playlist.songs.map((track) => legacyTrack(track)) };
    }
    return playlist;
  }
  return jiosaavn.getPlaylistById(id);
}

function bestMatchingTrack(tracks, candidate, title = cleanTrackTitle(itemTitle(candidate)), artist = itemArtist(candidate, 'song')) {
  const expectedTitle = normalizeText(cleanTrackTitle(title));
  const expectedArtist = normalizeText(primaryArtist(artist));
  const requestedTitle = itemTitle(candidate) || title;
  if (!expectedTitle) return null;
  const expectedWords = expectedTitle.split(' ').filter(Boolean);
  const expectedTokens = new Set(expectedWords);
  const knownArtist = expectedArtist && expectedArtist !== 'unknown artist';
  const ranked = tracks.filter((track) => !isNonOriginalVersion(track, requestedTitle)).map((track) => {
    const trackTitle = normalizeText(cleanTrackTitle(itemTitle(track)));
    const trackTokens = new Set(trackTitle.split(' ').filter(Boolean));
    const sharedTokens = [...expectedTokens].filter((token) => trackTokens.has(token)).length;
    const titleSimilarity = sharedTokens / Math.max(expectedTokens.size, trackTokens.size, 1);
    const exactTitle = trackTitle === expectedTitle;
    const phraseMatch = trackTitle === expectedTitle
      || trackTitle.startsWith(`${expectedTitle} `)
      || trackTitle.endsWith(` ${expectedTitle}`)
      || trackTitle.includes(` ${expectedTitle} `);
    const trackArtist = itemArtist(track, 'song');
    const artistMatch = artistsMatch(expectedArtist, trackArtist);
    const trackAlbum = typeof track.album === 'string' ? track.album : track.album?.title;
    const hasTrackArtist = normalizeText(trackArtist) && normalizeText(trackArtist) !== 'unknown artist';
    const contextMatch = Boolean(knownArtist && !hasTrackArtist
      && containsPhrase([trackAlbum, track.subtitle].filter(Boolean).join(' '), expectedArtist));
    const titleMatch = exactTitle
      || (phraseMatch && expectedWords.length > 1)
      || ((titleSimilarity >= 0.5 && artistMatch)
        || (titleSimilarity >= 0.75 && expectedTokens.size > 2));
    const verified = !knownArtist || artistMatch || contextMatch;
    const durationDifference = candidate.duration && track.duration
      ? Math.abs(Number(candidate.duration) - Number(track.duration))
      : 0;
    const score = (exactTitle ? 100 : phraseMatch ? 90 : titleSimilarity * 70)
      + (artistMatch ? 40 : expectedArtist ? -20 : 0)
      + (durationDifference <= 20 ? 5 : durationDifference > 60 ? -5 : 0)
      + Math.log10(Number(track.playCount) + 1);
    return { track, score, titleMatch, verified };
  }).sort((a, b) => b.score - a.score);
  return ranked.find((entry) => entry.titleMatch && entry.verified)?.track || null;
}

async function resolveAudioUrl(id, {
  title: suppliedTitle = '',
  artist: suppliedArtist = '',
  duration: suppliedDuration = 0,
  onTrackResolved = () => {},
  onProviderFailure = () => {},
} = {}) {
  if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) throw new TypeError('Invalid song ID');
  const parsed = parseProviderId(id);
  const canonicalId = parsed ? `${parsed.source}__${parsed.providerId}` : id;
  const cached = trackCache.get(id) || trackCache.get(canonicalId);
  const errors = [];
  const failures = [];
  let candidate = cached?.expiresAt > Date.now() ? cached.track : null;
  const recordFailure = (provider, stage, error) => {
    const reason = error instanceof Error ? error.message : String(error);
    const status = Number(error?.statusCode || error?.status)
      || Number(reason.match(/\bHTTP\s+(\d{3})\b/i)?.[1])
      || Number(reason.match(/\b(?:status|failed)\s*\(?(\d{3})\)?/i)?.[1])
      || Number(reason.match(/\((\d{3})\)/)?.[1])
      || null;
    const failure = { provider, stage, reason, status };
    failures.push(failure);
    if (error instanceof Error) errors.push(error);
    onProviderFailure(failure);
  };
  const withTimeout = async (promise, provider, timeoutMs) => {
    let timer;
    try {
      return await Promise.race([
        promise,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`${provider} timed out after ${timeoutMs}ms`)), timeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };
  const upgradeHttpToHttps = (url) => (
    typeof url === 'string' ? url.replace(/^http:\/\//i, 'https://') : url
  );

  if (!candidate && parsed) {
    try {
      const provider = providerByName.get(parsed.source);
      candidate = await provider.getTrack(parsed.providerId);
      if (candidate) rememberTracks([candidate]);
    } catch (error) {
      recordFailure(parsed.source, 'track metadata', error);
    }
  }

  if (!candidate && String(suppliedTitle).trim()) {
    candidate = {
      id,
      source: parsed?.source || '',
      title: String(suppliedTitle).trim(),
      artist: String(suppliedArtist || '').trim(),
      duration: Number(suppliedDuration) || 0,
      playCount: 0,
    };
    rememberTracks([candidate]);
  }

  if (candidate) {
    onTrackResolved({
      title: cleanTrackTitle(candidate.title),
      artist: primaryArtist(candidate.artist || ''),
    });
  }

  if (candidate?.audioUrl) return upgradeHttpToHttps(candidate.audioUrl);

  if (!parsed) {
    try {
      const audioUrl = await jiosaavn.resolveAudioUrl(id);
      if (audioUrl) return upgradeHttpToHttps(audioUrl);
    } catch (error) {
      recordFailure('jiosaavn', 'direct resolution', error);
    }
  }

  const cleanTitle = candidate ? cleanTrackTitle(candidate.title) : '';
  const cleanArtist = candidate ? primaryArtist(candidate.artist || '') : '';

  async function tryJioSaavn(query, stage) {
    if (!query.trim()) return null;
    try {
      const matches = await withTimeout(
        jiosaavn.search(query, 20),
        'JioSaavn',
        7000,
      );
      const match = bestMatchingTrack(matches, candidate, cleanTitle, cleanArtist);
      if (match?.audioUrl) return upgradeHttpToHttps(match.audioUrl);
      const topTitles = matches.slice(0, 2).map((track) => itemTitle(track));
      recordFailure(
        'jiosaavn',
        stage,
        `No matching track found; resultCount=${matches.length}; topTitles=${JSON.stringify(topTitles)}`,
      );
    } catch (error) {
      recordFailure('jiosaavn', stage, error);
    }
    return null;
  }

  if (candidate) {
    const artistSearchUrl = await tryJioSaavn(`${cleanTitle} ${cleanArtist}`, 'clean title + artist');
    if (artistSearchUrl) return artistSearchUrl;

    const titleOnlyUrl = await tryJioSaavn(cleanTitle, 'clean title only');
    if (titleOnlyUrl) return titleOnlyUrl;

    async function tryNavidrome() {
      const baseUrl = String(process.env.NAVIDROME_URL || '').trim().replace(/\/+$/, '');
      const username = String(process.env.NAVIDROME_USER || '').trim();
      const password = process.env.NAVIDROME_PASSWORD || '';
      if (!baseUrl || !username || !password) return null;

      const salt = crypto.randomBytes(8).toString('hex');
      const token = crypto.createHash('md5').update(`${password}${salt}`).digest('hex');
      const auth = {
        u: username,
        t: token,
        s: salt,
        v: '1.16.1',
        c: 'mehfil-fm',
        f: 'json',
      };

      try {
        const searchParams = new URLSearchParams({
          ...auth,
          query: `${cleanTitle} ${cleanArtist}`.trim(),
          songCount: '10',
          albumCount: '0',
          artistCount: '0',
        });
        const response = await fetch(`${baseUrl}/rest/search3?${searchParams}`, {
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) {
          throw new Error(`Navidrome search failed with HTTP ${response.status}`);
        }

        const payload = await response.json();
        const subsonicResponse = payload['subsonic-response'];
        if (subsonicResponse?.status !== 'ok') {
          throw new Error(subsonicResponse?.error?.message || 'Navidrome returned an invalid response');
        }

        const songs = subsonicResponse.searchResult3?.song;
        const tracks = (Array.isArray(songs) ? songs : songs ? [songs] : []).map((song) => ({
          id: String(song.id || ''),
          title: String(song.title || ''),
          artist: String(song.artist || ''),
          album: String(song.album || ''),
          duration: Number(song.duration) || 0,
        }));
        const match = bestMatchingTrack(tracks, candidate, cleanTitle, cleanArtist);
        if (!match?.id) {
          recordFailure(
            'navidrome',
            'search',
            `No matching original track found; resultCount=${tracks.length}`,
          );
          return null;
        }

        const streamParams = new URLSearchParams({ ...auth, id: match.id });
        return `${baseUrl}/rest/stream?${streamParams}`;
      } catch (error) {
        recordFailure('navidrome', 'search', error);
        return null;
      }
    }

    const navidromeUrl = await tryNavidrome();
    if (navidromeUrl) return navidromeUrl;

    async function tryYtDlp() {
      const binary = process.env.YT_DLP_PATH || 'yt-dlp';
      const searchQuery = `ytsearch5:${cleanTitle} ${cleanArtist} official audio`;
      let entries;
      try {
        const { stdout } = await execFileAsync(binary, [
          '--dump-json',
          '--no-playlist',
          '--flat-playlist',
          searchQuery,
        ], { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 });
        const parseErrors = [];
        entries = stdout.split(/\r?\n/).filter(Boolean).flatMap((line) => {
          try {
            return [JSON.parse(line)];
          } catch (error) {
            parseErrors.push(error);
            return [];
          }
        });
        if (parseErrors.length) {
          recordFailure('ytdlp', 'YouTube search metadata', parseErrors[0]);
        }
      } catch (error) {
        recordFailure('ytdlp', 'YouTube search', error);
        return null;
      }

      const tracks = entries.map((entry) => {
        const title = String(entry.title || '');
        const channel = String(entry.channel || entry.uploader || '');
        const titleNamesArtist = containsPhrase(title, cleanArtist);
        const artist = artistsMatch(cleanArtist, channel)
          ? channel
          : titleNamesArtist ? cleanArtist : channel;
        const videoId = String(entry.id || '');
        const webpageUrl = entry.webpage_url
          || (videoId ? `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}` : '');
        return {
          id: videoId,
          title,
          artist,
          subtitle: channel,
          webpageUrl,
        };
      });
      const match = bestMatchingTrack(tracks, candidate, cleanTitle, cleanArtist);
      if (!match?.webpageUrl) {
        recordFailure(
          'ytdlp',
          'YouTube search',
          `No matching original track found; resultCount=${entries.length}`,
        );
        return null;
      }

      try {
        const { stdout } = await execFileAsync(binary, [
          '-f',
          'bestaudio',
          '-g',
          '--no-playlist',
          match.webpageUrl,
        ], { timeout: 15_000, maxBuffer: 1024 * 1024 });
        const audioUrl = stdout.trim().split(/\r?\n/).find((url) => {
          try {
            return ['http:', 'https:'].includes(new URL(url).protocol);
          } catch {
            return false;
          }
        });
        if (audioUrl) return upgradeHttpToHttps(audioUrl);
        recordFailure('ytdlp', 'YouTube audio extraction', 'No direct audio URL returned');
      } catch (error) {
        recordFailure('ytdlp', 'YouTube audio extraction', error);
      }
      return null;
    }

    const youtubeUrl = await tryYtDlp();
    if (youtubeUrl) return youtubeUrl;
  }

  if (!candidate && parsed?.source !== 'ytmusic'
      && !failures.some((failure) => failure.stage === 'track metadata')) {
    recordFailure(parsed?.source || 'catalog', 'track metadata', 'No track metadata available');
  }

  const failure = new AggregateError(errors, 'Unable to resolve audio stream');
  failure.failures = failures;
  failure.track = candidate ? {
    title: cleanTrackTitle(candidate.title),
    artist: primaryArtist(candidate.artist || ''),
  } : null;
  throw failure;
}

async function getRecommendations(songId, context = {}) {
  const cached = trackCache.get(songId);
  if (!cached || cached.expiresAt <= Date.now()) {
    return jiosaavn.getRecommendations(songId, context);
  }
  const { track } = cached;
  const query = [track.artist, track.album].filter(Boolean).join(' ');
  const results = await Promise.allSettled([
    jiosaavn.search(query, 20),
    providerByName.get('ytmusic').searchTracks(query),
  ]);
  const tracks = [];
  const seen = new Set([songId]);
  for (const result of results) {
    if (result.status !== 'fulfilled') continue;
    for (const item of result.value) {
      const legacy = item.videoId ? item : legacyTrack(item);
      if (!item.videoId) rememberTracks([item]);
      if (seen.has(legacy.videoId)) continue;
      seen.add(legacy.videoId);
      tracks.push(legacy);
      if (tracks.length >= 20) return tracks;
    }
  }
  if (!tracks.length) throw new AggregateError(results.map((result) => result.reason), 'Radio recommendations unavailable');
  return tracks;
}

function isValidSongId(id) {
  return typeof id === 'string' && /^[\w-]+$/.test(id);
}

module.exports = {
  searchAll,
  getHomeFeed,
  getAlbumById,
  getArtistById,
  getPlaylistById,
  getRecommendations,
  resolveAudioUrl,
  isValidSongId,
};
