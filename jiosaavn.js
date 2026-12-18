'use strict';

const crypto = require('node:crypto');
const net = require('node:net');

net.setDefaultAutoSelectFamily(false);

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept': 'application/json, text/plain, */*',
  'Accept-Language': 'en-US,en;q=0.9',
  'Connection': 'keep-alive',
};

const BASE = 'https://www.jiosaavn.com/api.php';
const SEARCH_API = `${BASE}?__call=search.getResults&_format=json&_marker=0&api_version=4&ctx=web6dot0`;
const SONG_API   = `${BASE}?__call=song.getDetails&_format=json&_marker=0&api_version=4&ctx=web6dot0`;
const DES_KEY    = Buffer.from('38346591', 'utf8');
const ID_REGEX   = /^[-_a-zA-Z0-9]+$/;

const SEARCH_CACHE_TTL_MS = 30_000;
const CATALOG_CACHE_TTL_MS = 5 * 60_000;

const searchCache = new Map();
const trackCache  = new Map();
const catalogCache = new Map();

// ── Text helpers ──────────────────────────────────────────────────────────────

function decodeHtml(value) {
  return String(value || '')
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&apos;|&#39;|&#039;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#([0-9]+);/g, (_, dec) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)));
}

function cleanText(value) {
  return decodeHtml(value).replace(/\u0026/gi, '&').replace(/\u0027/g, "'").trim();
}

function img500(raw) {
  return cleanText(raw || '').replace(/150x150|50x50|100x100/g, '500x500');
}

// ── DES decrypt ───────────────────────────────────────────────────────────────

function decryptMediaUrl(encryptedUrl) {
  if (typeof encryptedUrl !== 'string' || !encryptedUrl.trim()) return '';
  try {
    const encrypted = Buffer.from(encryptedUrl.trim(), 'base64');
    let decipher;
    try {
      decipher = crypto.createDecipheriv('des-ecb', DES_KEY, null);
    } catch {
      decipher = crypto.createDecipheriv('des-ede3', Buffer.concat([DES_KEY, DES_KEY, DES_KEY]), null);
    }
    decipher.setAutoPadding(true);
    const decrypted = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]).toString('utf8');
    return decrypted.replace(/_96\.mp4|_160\.mp4/g, '_320.mp4');
  } catch {
    return '';
  }
}

// ── Normalizers ───────────────────────────────────────────────────────────────

function normalizeTrack(song) {
  if (!song || !song.id) return null;
  const more = song.more_info || song.moreInfo || {};
  const encryptedUrl = more.encrypted_media_url || song.encrypted_media_url;
  const directUrl    = more.media_url || song.media_url;
  const decryptedUrl = decryptMediaUrl(encryptedUrl);
  const audioUrl = cleanText(decryptedUrl || directUrl || '')
    .replace(/_96\.mp4|_160\.mp4/g, '_320.mp4');
  if (!audioUrl) return null;

  const coverArt = img500(more.image || song.image || '');
  const artist   = cleanText(more.singers || more.music || song.subtitle || 'Unknown Artist');
  const albumId  = cleanText(more.album_id || '');
  const artistId = cleanText(
    more.artistMap?.primary_artists?.[0]?.id ||
    more.artist_id ||
    more.primary_artists_id ||
    '',
  );
  const primaryArtist = cleanText(more.artistMap?.primary_artists?.[0]?.name || '');
  const track = {
    id: String(song.id),
    title: cleanText(song.title || song.name || 'Unknown Track'),
    artist,
    primaryArtist,
    artistId,
    album: cleanText(more.album || song.album || ''),
    albumId,
    duration: Number(more.duration || song.duration || 0) || 0,
    language: cleanText(more.language || song.language || ''),
    genre: cleanText(more.genre || song.genre || ''),
    mood: cleanText(more.mood || song.mood || ''),
    coverArt,
    audioUrl,
    videoId: String(song.id),
    thumbnail: coverArt,
  };
  Object.defineProperties(track, {
    year: {
      value: Number(more.year || more.release_date?.slice(0, 4) || song.year || 0) || 0,
    },
    playCount: {
      value: Number(more.play_count || song.play_count || 0) || 0,
    },
  });
  return track;
}

function normalizeAlbum(album) {
  if (!album || !album.id) return null;
  const more = album.more_info || album.moreInfo || {};
  const artists = cleanText(
    more.artistMap?.primary_artists?.map((a) => a.name).join(', ') ||
    more.music || album.subtitle || '',
  );
  const primaryArtistId = more.artistMap?.primary_artists?.[0]?.id || more.primary_artists_id || '';
  return {
    id: String(album.id),
    title: cleanText(album.title || album.name || ''),
    subtitle: cleanText(album.subtitle || ''),
    year: Number(more.year || more.release_date?.slice(0, 4) || 0) || 0,
    artwork: img500(album.image || ''),
    primaryArtists: artists,
    primaryArtistId: String(primaryArtistId),
    songCount: Number(more.song_count || 0) || 0,
    songs: [],
  };
}

function normalizeArtist(artist) {
  const id = artist?.artistId || artist?.artist_id || artist?.id;
  if (!id) return null;
  return {
    id: String(id),
    name: cleanText(artist.name || ''),
    image: img500(artist.image || ''),
    followerCount: Number(artist.follower_count || artist.followerCount || 0) || 0,
    bio: cleanText(Array.isArray(artist.bio) ? (artist.bio[0]?.text || '') : (artist.bio || '')),
    topSongs: [],
    topAlbums: [],
    singles: [],
  };
}

function normalizePlaylist(pl) {
  const id = pl?.id || pl?.listid;
  if (!id) return null;
  const more = pl.more_info || pl.moreInfo || {};
  return {
    id: String(id),
    title: cleanText(pl.title || pl.name || pl.listname || ''),
    subtitle: cleanText(pl.subtitle || ''),
    artwork: img500(pl.image || ''),
    songCount: Number(more.song_count || pl.song_count || 0) || 0,
    songs: [],
  };
}

// ── HTTP ──────────────────────────────────────────────────────────────────────

async function fetchJson(url, signal) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: HEADERS,
        signal: signal || AbortSignal.timeout(20_000),
      });
      if (!response.ok) throw new Error(`JioSaavn request failed (${response.status})`);
      return await response.json();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

function getCached(key) {
  const entry = catalogCache.get(key);
  if (entry && entry.expiresAt > Date.now()) return entry.value;
  if (entry) catalogCache.delete(key);
  return null;
}

function setCached(key, value) {
  catalogCache.set(key, { value, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS });
  return value;
}

function resultItems(payload, keys) {
  if (Array.isArray(payload)) return payload;
  const nestedArray = (value, depth = 0) => {
    if (Array.isArray(value)) return value;
    if (!value || typeof value !== 'object' || depth >= 3) return null;
    for (const key of ['data', 'results', 'items', 'songs', 'albums', 'artists', 'playlists', 'charts', 'topSongs', 'top_songs', 'topAlbums', 'top_albums', 'singles']) {
      const result = nestedArray(value[key], depth + 1);
      if (result) return result;
    }
    return null;
  };
  for (const key of keys) {
    const result = nestedArray(payload?.[key]);
    if (result) return result;
  }
  return [];
}

function releasePriority(item, currentYear) {
  const more = item?.more_info || item?.moreInfo || {};
  const title = cleanText(item?.title || item?.name || '');
  const year = Number(more.year || more.release_date?.slice(0, 4) || item?.year || 0);
  const official = Boolean(more.label || more.copyright || item?.label);
  const lowQuality = /\b(cover|karaoke|tribute|recreated|remake|8d audio)\b/i.test(title);
  return (year === currentYear ? 20 : 0) + (official ? 10 : 0) - (lowQuality ? 100 : 0);
}

function prioritizeReleases(items, currentYear) {
  return items
    .map((item, index) => ({ item, index, priority: releasePriority(item, currentYear) }))
    .sort((a, b) => b.priority - a.priority || a.index - b.index)
    .map(({ item }) => item);
}

async function getLatestAlbums(language, year, signal) {
  const contentUrl = `${BASE}?__call=content.getAlbums&_format=json&_marker=0&api_version=4&ctx=web6dot0&language=${encodeURIComponent(language)}&year=${year}&sort=latest&n=12&p=1`;
  const fallbackUrl = `${BASE}?__call=search.getAlbumResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&q=${encodeURIComponent(`new ${language} albums ${year}`)}&n=12&p=1`;
  let contentError;
  try {
    const payload = await fetchJson(contentUrl, signal);
    const albums = resultItems(payload, ['albums', 'results']);
    if (albums.length) return albums;
  } catch (error) {
    contentError = error;
  }

  try {
    const payload = await fetchJson(fallbackUrl, signal);
    return resultItems(payload, ['albums', 'results']);
  } catch (error) {
    if (contentError) {
      throw new AggregateError([contentError, error], `Unable to load ${language} new releases`);
    }
    throw error;
  }
}

// ── Track cache ───────────────────────────────────────────────────────────────

function cacheTrack(track) {
  if (track) trackCache.set(track.id, { track, expiresAt: Date.now() + 10 * 60_000 });
}

// ── Public API ────────────────────────────────────────────────────────────────

async function search(query, limit = 10) {
  if (typeof query !== 'string' || !query.trim()) throw new TypeError('Search query must not be empty');
  const normalizedQuery = query.trim();
  const safeLimit = Math.max(1, Math.min(50, Math.floor(Number(limit) || 10)));
  const cacheKey = `search|${normalizedQuery}|${safeLimit}`;
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.results;
  if (cached) searchCache.delete(cacheKey);

  const payload = await fetchJson(`${SEARCH_API}&q=${encodeURIComponent(normalizedQuery)}&n=${safeLimit}&p=1`);
  const songs = Array.isArray(payload) ? payload
    : Array.isArray(payload?.results) ? payload.results
      : [];
  const results = songs.map(normalizeTrack).filter(Boolean).slice(0, safeLimit);
  results.forEach(cacheTrack);
  searchCache.set(cacheKey, { results, expiresAt: SEARCH_CACHE_TTL_MS + Date.now() });
  return results;
}

async function searchAll(query, { signal } = {}) {
  if (typeof query !== 'string' || !query.trim()) throw new TypeError('Search query must not be empty');
  const q = query.trim();
  const cacheKey = `searchAll|${q}`;
  const hit = getCached(cacheKey);
  if (hit) return hit;

  const [songsPayload, albumsPayload, artistsPayload, playlistsPayload] = await Promise.all([
    fetchJson(`${BASE}?__call=search.getResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&q=${encodeURIComponent(q)}&n=20&p=1`, signal),
    fetchJson(`${BASE}?__call=search.getAlbumResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&q=${encodeURIComponent(q)}&n=6&p=1`, signal),
    fetchJson(`${BASE}?__call=search.getArtistResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&q=${encodeURIComponent(q)}&n=6&p=1`, signal),
    fetchJson(`${BASE}?__call=search.getPlaylistResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&q=${encodeURIComponent(q)}&n=6&p=1`, signal),
  ]);

  const currentYear = new Date().getFullYear();
  const rawSongs = prioritizeReleases(resultItems(songsPayload, ['results', 'songs']), currentYear);
  const songs = rawSongs.map(normalizeTrack).filter(Boolean);
  songs.forEach(cacheTrack);

  const rawAlbums = prioritizeReleases(resultItems(albumsPayload, ['albums']), currentYear);
  const albums = rawAlbums.map(normalizeAlbum).filter(Boolean);

  const rawArtists = resultItems(artistsPayload, ['artists']);
  const artists = rawArtists.map(normalizeArtist).filter(Boolean);

  const rawPlaylists = resultItems(playlistsPayload, ['playlists']);
  const playlists = rawPlaylists.map(normalizePlaylist).filter(Boolean);

  const topQuery = songs[0]
    ? { ...songs[0], type: 'song' }
    : albums[0]
      ? { ...albums[0], type: 'album' }
      : artists[0]
        ? { ...artists[0], type: 'artist' }
        : playlists[0]
          ? { ...playlists[0], type: 'playlist' }
          : null;
  const result = { topQuery, songs, albums, artists, playlists };
  return setCached(cacheKey, result);
}

async function getHomeFeed({ signal } = {}) {
  const cacheKey = 'home';
  const hit = getCached(cacheKey);
  if (hit) return hit;

  const year = new Date().getFullYear();
  const languages = ['hindi', 'telugu', 'english'];
  const [launch, charts, releaseResults] = await Promise.all([
    fetchJson(`${BASE}?__call=webapi.getLaunchData&_format=json&_marker=0&api_version=4&ctx=web6dot0`, signal),
    fetchJson(`${BASE}?__call=content.getCharts&_format=json&_marker=0&api_version=4&ctx=web6dot0&n=10&p=1`, signal),
    Promise.allSettled(languages.map((language) => getLatestAlbums(language, year, signal))),
  ]);

  const releaseFailures = releaseResults
    .filter((result) => result.status === 'rejected')
    .map((result) => result.reason);
  const rawReleases = releaseResults
    .filter((result) => result.status === 'fulfilled')
    .flatMap((result) => result.value);
  if (!rawReleases.length && releaseFailures.length === languages.length) {
    throw new AggregateError(releaseFailures, 'Unable to load new releases');
  }
  const releaseMap = new Map(
    prioritizeReleases(rawReleases, year)
      .map(normalizeAlbum)
      .filter(Boolean)
      .map((album) => [album.id, album]),
  );
  const newReleases = [...releaseMap.values()].slice(0, 12);

  const trendingAlbums = resultItems(launch, ['new_albums', 'albums'])
    .concat(resultItems(launch.trending, ['albums']))
    .map(normalizeAlbum).filter(Boolean).slice(0, 12);

  const topCharts = resultItems(charts, ['data', 'charts', 'playlists'])
    .map(normalizePlaylist).filter(Boolean).slice(0, 10);

  const curatedPlaylists = resultItems(launch, ['top_playlists', 'featured_playlists', 'playlists'])
    .map(normalizePlaylist).filter(Boolean).slice(0, 12);

  const feed = { newReleases, trendingAlbums, topCharts, curatedPlaylists };
  return setCached(cacheKey, feed);
}

async function getAlbumById(id) {
  if (typeof id !== 'string' || !id) throw new TypeError('Invalid album ID');
  const cacheKey = `album|${id}`;
  const hit = getCached(cacheKey);
  if (hit) return hit;

  const payload = await fetchJson(
    `${BASE}?__call=content.getAlbumDetails&_format=json&_marker=0&api_version=4&ctx=web6dot0&albumid=${encodeURIComponent(id)}`,
  );
  const album = normalizeAlbum(payload);
  if (!album) throw new Error('Album not found');

  const rawSongs = resultItems(payload, ['songs', 'list']);
  album.songs = rawSongs.map(normalizeTrack).filter(Boolean);
  album.songs.forEach(cacheTrack);

  return setCached(cacheKey, album);
}

async function getArtistById(id) {
  if (typeof id !== 'string' || !id) throw new TypeError('Invalid artist ID');
  const cacheKey = `artist|${id}`;
  const hit = getCached(cacheKey);
  if (hit) return hit;

  const payload = await fetchJson(
    `${BASE}?__call=artist.getArtistPageDetails&_format=json&_marker=0&api_version=4&ctx=web6dot0&artistId=${encodeURIComponent(id)}&n_song=10&n_album=9&page=0`,
  );
  const artist = normalizeArtist(payload);
  if (!artist) throw new Error('Artist not found');

  artist.topSongs = resultItems(payload, ['topSongs', 'top_songs'])
    .map(normalizeTrack).filter(Boolean);
  artist.topSongs.forEach(cacheTrack);

  artist.topAlbums = resultItems(payload, ['topAlbums', 'top_albums'])
    .map(normalizeAlbum).filter(Boolean);

  artist.singles = resultItems(payload, ['singles'])
    .map(normalizeAlbum).filter(Boolean);

  return setCached(cacheKey, artist);
}

async function getPlaylistById(id) {
  if (typeof id !== 'string' || !id) throw new TypeError('Invalid playlist ID');
  const cacheKey = `playlist|${id}`;
  const hit = getCached(cacheKey);
  if (hit) return hit;

  const payload = await fetchJson(
    `${BASE}?__call=playlist.getDetails&_format=json&_marker=0&api_version=4&ctx=web6dot0&listid=${encodeURIComponent(id)}`,
  );
  const pl = normalizePlaylist(payload);
  if (!pl) throw new Error('Playlist not found');

  pl.songs = resultItems(payload, ['songs', 'list'])
    .map(normalizeTrack).filter(Boolean);
  pl.songs.forEach(cacheTrack);

  return setCached(cacheKey, pl);
}

async function getRecommendations(songId, context = {}) {
  if (typeof songId !== 'string' || !ID_REGEX.test(songId)) throw new TypeError('Invalid song ID');
  const knownTrack = trackCache.get(songId)?.track;
  const language = String(context.language || knownTrack?.language || '').trim();
  const artist = String(context.artist || knownTrack?.primaryArtist || knownTrack?.artist || '').trim();
  const genre = String(context.genre || knownTrack?.genre || '').trim();
  const mood = String(context.mood || knownTrack?.mood || '').trim();
  const cacheKey = `radio|${songId}|${language}|${artist}|${genre}|${mood}`;
  const hit = getCached(cacheKey);
  if (hit) return hit;

  const recoUrl = `${BASE}?__call=reco.getreco&_format=json&_marker=0&api_version=4&ctx=web6dot0&pid=${encodeURIComponent(songId)}&n=20`;
  const [recoResult, stationResult] = await Promise.allSettled([
    fetchJson(recoUrl),
    fetchJson(`${BASE}?__call=webradio.createEntityStation&_format=json&_marker=0&api_version=4&ctx=web6dot0&entity_id=${encodeURIComponent(songId)}&entity_type=song`)
      .then(async (station) => {
        const stationId = station?.stationid || station?.stationId || station?.data?.stationid || station?.id;
        if (!stationId) return [];
        const stationUrl = `${BASE}?__call=webradio.getSong&_format=json&_marker=0&api_version=4&ctx=web6dot0&stationid=${encodeURIComponent(stationId)}&k=${encodeURIComponent(stationId)}&next=1&n=20`;
        const payload = await fetchJson(stationUrl);
        return resultItems(payload, ['songs', 'results', 'data']);
      }),
  ]);

  const tracks = [];
  const seen = new Set([songId]);
  function append(items) {
    for (const item of items) {
      const track = item?.audioUrl && item?.videoId ? item : normalizeTrack(item);
      if (!track || seen.has(track.videoId)) continue;
      seen.add(track.videoId);
      tracks.push(track);
      cacheTrack(track);
    }
  }

  if (recoResult.status === 'fulfilled') {
    append(resultItems(recoResult.value, ['songs', 'results', 'data']));
  }
  if (stationResult.status === 'fulfilled') append(stationResult.value);

  const query = [language, artist, genre, mood].filter(Boolean).join(' ');
  const failures = [recoResult, stationResult]
    .filter((result) => result.status === 'rejected')
    .map((result) => result.reason);
  if (tracks.length < 20 && query) {
    const fallbackResult = await Promise.allSettled([search(query, 20)]);
    if (fallbackResult[0].status === 'fulfilled') append(fallbackResult[0].value);
    else failures.push(fallbackResult[0].reason);
  }
  if (!tracks.length && failures.length) {
    throw new AggregateError(failures, 'JioSaavn radio recommendations unavailable');
  }
  return setCached(cacheKey, tracks);
}

async function resolveSong(id) {
  if (typeof id !== 'string' || !ID_REGEX.test(id)) throw new TypeError('Invalid song ID');
  const cached = trackCache.get(id);
  if (cached && cached.expiresAt > Date.now()) return cached.track;
  if (cached) trackCache.delete(id);

  const payload = await fetchJson(`${SONG_API}&pids=${encodeURIComponent(id)}`);
  const song = payload?.[id] || (Array.isArray(payload?.songs) && payload.songs[0]) || payload;
  const track = normalizeTrack(song);
  if (!track) throw new Error('Song not found');
  cacheTrack(track);
  return track;
}

async function resolveAudioUrl(id) {
  const track = await resolveSong(id);
  if (!track.audioUrl) throw new Error('No audio URL available for song');
  return track.audioUrl;
}

module.exports = {
  search,
  searchAll,
  getHomeFeed,
  getAlbumById,
  getArtistById,
  getPlaylistById,
  getRecommendations,
  resolveSong,
  resolveAudioUrl,
  decryptMediaUrl,
  cleanText,
  isValidSongId: (id) => typeof id === 'string' && ID_REGEX.test(id),
};
