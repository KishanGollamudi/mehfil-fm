'use strict';

const unavailable = () => new Error('YouTube Music resolution is disabled');

async function searchTracks() {
  return [];
}

async function search() {
  return { tracks: [], albums: [], artists: [], playlists: [] };
}

async function home() {
  return { newReleases: [], trendingAlbums: [], topCharts: [], curatedPlaylists: [], tracks: [] };
}

async function getTrack() {
  throw unavailable();
}

async function resolveTrack() {
  throw unavailable();
}

async function getPlaylist() {
  throw new Error('Playlist not found');
}

module.exports = { name: 'ytmusic', search, home, searchTracks, getTrack, resolveTrack, getPlaylist };
