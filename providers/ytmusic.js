'use strict';

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { normalizeTrack } = require('./normalize');

const execFileAsync = promisify(execFile);
const YT_DLP = process.env.YT_DLP_PATH || 'yt-dlp';
const homePlaylists = new Map();

async function runYtDlp(args, { signal, timeout = 15_000 } = {}) {
  const { stdout } = await execFileAsync(YT_DLP, args, {
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
    signal,
    timeout,
    windowsHide: true,
  });
  return stdout.trim();
}

function normalizeEntry(entry) {
  if (!entry?.id || !entry?.title) return null;
  const title = String(entry.title);
  const artist = String(entry.artist || entry.channel || entry.uploader || 'Unknown Artist');
  const yearMatch = title.match(/\b(19|20)\d{2}\b/);
  return normalizeTrack({
    id: entry.id,
    source: 'ytmusic',
    title,
    artist,
    album: entry.album || '',
    year: entry.release_year || (yearMatch ? Number(yearMatch[0]) : 0),
    artworkUrl: entry.thumbnail || entry.thumbnails?.at(-1)?.url || '',
    duration: entry.duration,
    playCount: entry.view_count,
  });
}

async function searchTracks(query, { signal } = {}) {
  const args = [
    '--dump-single-json', '--flat-playlist', '--no-warnings', '--skip-download',
    `ytsearch10:${query}`,
  ];
  let payload;
  try {
    payload = JSON.parse(await runYtDlp(args, { signal, timeout: 15_000 }));
  } catch (error) {
    if (error.signal !== 'SIGTERM' || !error.stdout) throw error;
    try {
      payload = JSON.parse(String(error.stdout));
    } catch {
      throw error;
    }
    if (!Array.isArray(payload?.entries)) throw error;
  }
  if (!Array.isArray(payload?.entries)) {
    throw new Error('yt-dlp search returned invalid JSON without entries');
  }
  return (payload.entries || []).map(normalizeEntry).filter(Boolean);
}

async function search(query, options = {}) {
  return { tracks: await searchTracks(query, options), albums: [], artists: [], playlists: [] };
}

async function home({ signal } = {}) {
  const tracks = await searchTracks(`new music ${new Date().getFullYear()}`, { signal });
  const playlist = {
    id: 'ytmusic__home',
    title: 'New & Trending on YouTube Music',
    subtitle: '',
    artwork: tracks[0]?.artworkUrl || '',
    songCount: tracks.length,
    songs: [],
  };
  homePlaylists.set('home', { ...playlist, songs: tracks });
  return {
    newReleases: [],
    trendingAlbums: [],
    topCharts: [],
    curatedPlaylists: tracks.length ? [playlist] : [],
    tracks,
  };
}

async function resolveTrack(trackOrId) {
  const videoId = typeof trackOrId === 'string'
    ? trackOrId.replace(/^ytmusic__/, '')
    : trackOrId?.id?.replace(/^ytmusic__/, '');
  if (!/^[\w-]{6,20}$/.test(videoId || '')) throw new Error('Invalid YouTube Music video ID');
  const output = await runYtDlp([
    '--no-warnings', '--no-playlist', '-f', 'bestaudio', '--get-url',
    `https://www.youtube.com/watch?v=${videoId}`,
  ], { timeout: 20_000 });
  const audioUrl = output.split(/\r?\n/).find(Boolean);
  if (!audioUrl || new URL(audioUrl).protocol !== 'https:') {
    throw new Error('YouTube Music did not provide a secure audio URL');
  }
  return audioUrl;
}

async function getTrack(id) {
  const videoId = String(id).replace(/^ytmusic__/, '');
  if (!/^[\w-]{6,20}$/.test(videoId)) throw new Error('Invalid YouTube Music video ID');
  const output = await runYtDlp([
    '--dump-single-json', '--no-warnings', '--skip-download',
    `https://www.youtube.com/watch?v=${videoId}`,
  ], { timeout: 8000 });
  return normalizeEntry(JSON.parse(output));
}

async function getPlaylist(id) {
  const playlist = homePlaylists.get(id);
  if (!playlist) throw new Error('Playlist not found');
  return {
    ...playlist,
    songs: playlist.songs.map((track) => ({
      id: track.id,
      title: track.title,
      artist: track.artist,
      primaryArtist: track.artist,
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
    })),
  };
}

module.exports = { name: 'ytmusic', search, home, searchTracks, getTrack, resolveTrack, getPlaylist };
