'use strict';

const jiosaavn = require('./jiosaavn');
const providers = [
  require('./providers/jiosaavn'),
  require('./providers/ytmusic'),
  require('./providers/deezer'),
];
const { primaryArtist } = require('./providers/normalize');

const PROVIDER_TIMEOUT_MS = 3000;
const HOME_CACHE_TTL_MS = 15 * 60_000;
const TRACK_CACHE_TTL_MS = 60 * 60_000;
const homeCache = { expiresAt: 0, value: null };
const trackCache = new Map();
const providerByName = new Map(providers.map((provider) => [provider.name, provider]));
const PENALTY_PATTERN = /\b(breakcore|sped\s*up|slowed|reverb|nightcore|8d|lofi|lo-fi|mashup|karaoke|tribute|ringtone|instrumental|cover|remix|bootleg|flip|edit|demo|parody|dj\s+mix|status|whatsapp)\b/gi;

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
  for (const track of tracks) trackCache.set(track.id, { track, expiresAt });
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
  const match = /^(ytmusic|deezer)__([^]+)$/.exec(id);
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

function bestMatchingTrack(tracks, candidate) {
  const key = itemIdentity(candidate, 'song');
  const titleKey = normalizeText(itemTitle(candidate));
  const artistKey = normalizeText(itemArtist(candidate, 'song'));
  return tracks.find((track) => itemIdentity(track, 'song') === key)
    || tracks.find((track) => itemIdentity(track, 'song').startsWith(`${titleKey}|`)
      && normalizeText(itemArtist(track, 'song')).includes(artistKey));
}

async function resolveAudioUrl(id) {
  if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) throw new TypeError('Invalid song ID');
  const cached = trackCache.get(id);
  const parsed = parseProviderId(id);
  const errors = [];
  let candidate = cached?.expiresAt > Date.now() ? cached.track : null;

  // ── Normal provider resolution ──────────────────────────────────────────────
  if (!candidate && parsed) {
    try {
      candidate = await providerByName.get(parsed.source).getTrack(parsed.providerId);
      if (candidate) rememberTracks([candidate]);
    } catch (error) {
      errors.push(error);
    }
  }

  // ── HTTP → HTTPS upgrade for any audio URL we encounter ───────────────────────
  function upgradeHttpToHttps(url) {
    if (typeof url !== 'string') return url;
    return url.replace(/^http:\/\//i, 'https://');
  }

  // ── Fallback JioSaavn search with cleaned title ──────────────────────────────
  async function tryJioSaavnFallback(cleanTitle, artist) {
    if (!cleanTitle.trim()) return null;
    try {
      const jioMatches = await jiosaavn.search(`${cleanTitle} ${artist}`, 10);
      const jioMatch = bestMatchingTrack(jioMatches, { title: cleanTitle, artist });
      if (jioMatch?.audioUrl) {
        const httpsUrl = upgradeHttpToHttps(jioMatch.audioUrl);
        if (httpsUrl) return httpsUrl;
      }
    } catch (error) {
      errors.push(error);
    }
    return null;
  }

  // ── Primary resolution path ─────────────────────────────────────────────────
  if (candidate) {
    // Direct candidate audioUrl (from provider like Deezer) — upgrade http→https
    if (candidate.audioUrl) {
      const httpsUrl = upgradeHttpToHttps(candidate.audioUrl);
      if (httpsUrl) return httpsUrl;
    }
    // Fallback: JioSaavn search with original title
    try {
      const jioMatches = await jiosaavn.search(`${candidate.title} ${candidate.artist}`, 10);
      const jioMatch = bestMatchingTrack(jioMatches, candidate);
      if (jioMatch?.audioUrl) {
        const httpsUrl = upgradeHttpToHttps(jioMatch.audioUrl);
        if (httpsUrl) return httpsUrl;
      }
    } catch (error) {
      errors.push(error);
    }

    // ── Fallback: search with cleaned title + artist, then clean title only ────
    const cleanTitle = cleanTrackTitle(candidate.title);
    const cleanArtist = normalizeText(candidate.artist || '');
    try {
      const fallbackUrl = await tryJioSaavnFallback(cleanTitle, cleanArtist);
      if (fallbackUrl) return fallbackUrl;
    } catch (error) {
      errors.push(error);
    }

    // ── Fallback: search with clean title only (artist-scoped may miss) ────────
    try {
      const fallbackUrl2 = await tryJioSaavnFallback(cleanTitle, '');
      if (fallbackUrl2) return fallbackUrl2;
    } catch (error) {
      errors.push(error);
    }
  }

  // ── YouTube Music path ──────────────────────────────────────────────────────
  if (!parsed) {
    try {
      return await jiosaavn.resolveAudioUrl(id);
    } catch (error) {
      errors.push(error);
    }
  }

  // ── ytmusic parsed ID resolution ────────────────────────────────────────────
  if (parsed?.source === 'ytmusic') {
    try {
      const httpsUrl = upgradeHttpToHttps(
        await providerByName.get('ytmusic').resolveTrack(parsed.providerId)
      );
      if (httpsUrl) return httpsUrl;
    } catch (error) {
      errors.push(error);
    }
  }

  // ── Log detailed failure information for tracing ────────────────────────────
  const logTitle = candidate ? cleanTrackTitle(candidate.title) : '';
  const logArtist = candidate ? normalizeText(candidate.artist || '') : '';
  request.log.error({
    id,
    originalTitle: candidate?.title,
    cleanTitle: logTitle,
    artist: logArtist,
    errors: errors.map((e) => e.message),
  }, 'Audio resolution failed after all providers');

  throw new AggregateError(errors, 'Unable to resolve audio stream');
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
