'use strict';

const { normalizeTrack, normalizeAlbum, normalizeArtist, providerId } = require('./normalize');

const API_BASE = 'https://api.deezer.com';

async function getJson(path, signal) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { Accept: 'application/json' },
    signal: signal || AbortSignal.timeout(2500),
  });
  if (!response.ok) throw new Error(`Deezer request failed (${response.status})`);
  const payload = await response.json();
  if (payload?.error) throw new Error(payload.error.message || 'Deezer request failed');
  return payload;
}

function normalizeDeezerTrack(track) {
  return normalizeTrack({
    id: track.id,
    source: 'deezer',
    title: track.title,
    artist: track.artist?.name,
    album: track.album?.title,
    year: track.album?.release_date?.slice(0, 4),
    artworkUrl: track.album?.cover_xl || track.album?.cover_big,
    duration: track.duration,
    playCount: track.rank,
  });
}

function normalizeDeezerAlbum(album) {
  return normalizeAlbum({
    id: album.id,
    source: 'deezer',
    title: album.title,
    artist: album.artist?.name,
    year: album.release_date?.slice(0, 4),
    artworkUrl: album.cover_xl || album.cover_big,
  });
}

function normalizeDeezerArtist(artist) {
  return normalizeArtist({
    id: artist.id,
    source: 'deezer',
    name: artist.name,
    artworkUrl: artist.picture_xl || artist.picture_big,
    playCount: artist.nb_fan,
  });
}

function legacyPlaylist(playlist) {
  return {
    id: providerId('deezer', playlist.id),
    title: playlist.title || '',
    subtitle: '',
    artwork: playlist.picture_xl || playlist.picture_big || '',
    songCount: Number(playlist.nb_tracks) || 0,
    songs: [],
  };
}

async function settleSearch(path, signal) {
  return getJson(path, signal);
}

async function search(query, { signal } = {}) {
  const q = encodeURIComponent(query);
  const paths = [
    `/search/track?q=${q}&limit=20`,
    `/search/album?q=${q}&limit=6`,
    `/search/artist?q=${q}&limit=6`,
    `/search/playlist?q=${q}&limit=6`,
  ];
  const results = await Promise.allSettled(paths.map((path) => settleSearch(path, signal)));
  if (results.every((result) => result.status === 'rejected')) {
    throw new AggregateError(results.map((result) => result.reason), 'Deezer search unavailable');
  }
  const value = (index) => results[index].status === 'fulfilled' ? results[index].value?.data || [] : [];
  return {
    tracks: value(0).map(normalizeDeezerTrack).filter(Boolean),
    albums: value(1).map(normalizeDeezerAlbum).filter(Boolean),
    artists: value(2).map(normalizeDeezerArtist).filter(Boolean),
    playlists: value(3).map(legacyPlaylist),
  };
}

async function home({ signal } = {}) {
  const results = await Promise.allSettled([
    getJson('/chart/0/albums?limit=12', signal),
    getJson('/chart/0/tracks?limit=12', signal),
    getJson('/chart/0/playlists?limit=12', signal),
  ]);
  if (results.every((result) => result.status === 'rejected')) {
    throw new AggregateError(results.map((result) => result.reason), 'Deezer home unavailable');
  }
  const value = (index) => results[index].status === 'fulfilled' ? results[index].value?.data || [] : [];
  return {
    newReleases: value(0).map(normalizeDeezerAlbum).filter(Boolean),
    trendingAlbums: [],
    topCharts: [],
    curatedPlaylists: value(2).map(legacyPlaylist),
    tracks: value(1).map(normalizeDeezerTrack).filter(Boolean),
  };
}

async function getAlbum(id) {
  const album = await getJson(`/album/${encodeURIComponent(id)}`);
  const tracks = album.tracks?.data || [];
  return {
    id: providerId('deezer', album.id),
    title: album.title || '',
    subtitle: '',
    year: Number(album.release_date?.slice(0, 4)) || 0,
    artwork: album.cover_xl || album.cover_big || '',
    primaryArtists: album.artist?.name || '',
    primaryArtistId: album.artist?.id ? providerId('deezer', album.artist.id) : '',
    songCount: Number(album.nb_tracks) || tracks.length,
    songs: tracks.map(normalizeDeezerTrack).filter(Boolean),
  };
}

async function getTrack(id) {
  const track = await getJson(`/track/${encodeURIComponent(id)}`);
  const normalized = normalizeDeezerTrack(track);
  if (!normalized) throw new Error('Track not found');
  return normalized;
}

async function getArtist(id) {
  const artist = await getJson(`/artist/${encodeURIComponent(id)}`);
  return {
    id: providerId('deezer', artist.id),
    name: artist.name || '',
    image: artist.picture_xl || artist.picture_big || '',
    followerCount: Number(artist.nb_fan) || 0,
    bio: '',
    topSongs: [],
    topAlbums: [],
    singles: [],
  };
}

async function getPlaylist(id) {
  const playlist = await getJson(`/playlist/${encodeURIComponent(id)}`);
  return {
    ...legacyPlaylist(playlist),
    songs: (playlist.tracks?.data || []).map(normalizeDeezerTrack).filter(Boolean),
  };
}

module.exports = { name: 'deezer', search, home, getTrack, getAlbum, getArtist, getPlaylist };
