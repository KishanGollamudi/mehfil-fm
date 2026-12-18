'use strict';

const jiosaavn = require('./jiosaavn');
const providers = [
  require('./providers/jiosaavn'),
  require('./providers/ytmusic'),
  require('./providers/deezer'),
];
const { dedupeKey, primaryArtist, entityRank } = require('./providers/normalize');

const PROVIDER_TIMEOUT_MS = 3000;
const HOME_CACHE_TTL_MS = 15 * 60_000;
const TRACK_CACHE_TTL_MS = 60 * 60_000;
const homeCache = { expiresAt: 0, value: null };
const trackCache = new Map();
const providerByName = new Map(providers.map((provider) => [provider.name, provider]));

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

function rankTrack(track) {
  const currentYear = new Date().getFullYear();
  const trustedSource = track.source === 'jiosaavn' || track.source === 'deezer' ? 20 : 0;
  const cleanTitle = /\b(cover|karaoke|tribute|recreated|remake|8d audio)\b/i.test(track.title) ? -100 : 0;
  return (track.year === currentYear ? 100 : track.year ? Math.max(0, track.year - 1900) / 10 : 0)
    + trustedSource + Math.log10(Math.max(0, track.playCount) + 1) + cleanTitle;
}

function mergeTracks(results) {
  const byKey = new Map();
  for (const result of results) {
    for (const track of result.tracks || []) {
      const key = dedupeKey(track);
      if (!key || key === '|') continue;
      const previous = byKey.get(key);
      if (!previous || rankTrack(track) > rankTrack(previous)) byKey.set(key, track);
    }
  }
  const tracks = [...byKey.values()].sort((a, b) => rankTrack(b) - rankTrack(a));
  rememberTracks(tracks);
  return tracks;
}

function mergeEntities(results, key) {
  const seen = new Set();
  const merged = [];
  for (const result of results) {
    for (const entity of result[key] || []) {
      const name = entity.title || '';
      const artist = primaryArtist(entity.artist);
      const identity = `${name.toLocaleLowerCase()}|${artist.toLocaleLowerCase()}`;
      if (seen.has(identity)) continue;
      seen.add(identity);
      merged.push(entity);
    }
  }
  return merged.sort((a, b) => entityRank(b) - entityRank(a));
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
  const tracks = mergeTracks(results).slice(0, 50)
    .map((track) => legacyTrack(track, legacyTrackById.get(track.id)));
  const albums = mergeEntities(results, 'albums').slice(0, 20)
    .map((album) => legacyAlbum(album, legacyAlbumById.get(album.id)));
  const artists = mergeEntities(results, 'artists').slice(0, 20)
    .map((artist) => legacyArtist(artist, legacyArtistById.get(artist.id)));
  const playlists = results.flatMap((result) => result.playlists || []).slice(0, 20);
  const topQuery = tracks[0]
    ? { ...tracks[0], type: 'song' }
    : albums[0]
      ? { ...albums[0], type: 'album' }
      : artists[0]
        ? { ...artists[0], type: 'artist' }
        : playlists[0]
          ? { ...playlists[0], type: 'playlist' }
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
    newReleases: mergeEntities(results, 'newReleases').slice(0, 12)
      .map((album) => legacyAlbum(album, legacyAlbumById.get(album.id))),
    trendingAlbums: mergeEntities(results, 'trendingAlbums').slice(0, 12)
      .map((album) => legacyAlbum(album, legacyAlbumById.get(album.id))),
    topCharts: results.flatMap((result) => result.topCharts || []).slice(0, 10),
    curatedPlaylists: results.flatMap((result) => result.curatedPlaylists || []).slice(0, 12),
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
  if (provider?.getArtist) return provider.getArtist(parsed.providerId);
  return jiosaavn.getArtistById(id);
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
  const key = dedupeKey(candidate);
  const titleKey = dedupeKey({ ...candidate, artist: '' }).split('|')[0];
  const artistKey = primaryArtist(candidate.artist).toLocaleLowerCase();
  return tracks.find((track) => dedupeKey(track) === key)
    || tracks.find((track) => dedupeKey(track).startsWith(`${titleKey}|`)
      && primaryArtist(track.artist).toLocaleLowerCase().includes(artistKey));
}

async function resolveAudioUrl(id) {
  if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) throw new TypeError('Invalid song ID');
  const cached = trackCache.get(id);
  const parsed = parseProviderId(id);
  const errors = [];
  let candidate = cached?.expiresAt > Date.now() ? cached.track : null;

  if (!candidate && parsed) {
    try {
      candidate = await providerByName.get(parsed.source).getTrack(parsed.providerId);
      if (candidate) rememberTracks([candidate]);
    } catch (error) {
      errors.push(error);
    }
  }

  if (!parsed) {
    try {
      return await jiosaavn.resolveAudioUrl(id);
    } catch (error) {
      errors.push(error);
    }
  }

  if (candidate) {
    try {
      const jioMatches = await jiosaavn.search(`${candidate.title} ${candidate.artist}`, 10);
      const jioMatch = bestMatchingTrack(jioMatches, candidate);
      if (jioMatch?.audioUrl) return jioMatch.audioUrl;
    } catch (error) {
      errors.push(error);
    }

    try {
      const matches = await providerByName.get('ytmusic').searchTracks(`${candidate.title} ${candidate.artist}`);
      const match = bestMatchingTrack(matches, candidate);
      if (match) return await providerByName.get('ytmusic').resolveTrack(match.id);
    } catch (error) {
      errors.push(error);
    }
  }

  if (parsed?.source === 'ytmusic') {
    try {
      return await providerByName.get('ytmusic').resolveTrack(parsed.providerId);
    } catch (error) {
      errors.push(error);
    }
  }
  throw new AggregateError(errors, 'Unable to resolve audio from JioSaavn or YouTube Music');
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
