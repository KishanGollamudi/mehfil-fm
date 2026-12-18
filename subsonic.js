'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const db = require('./db');
const { search, resolveSong } = require('./jiosaavn');
const {
  isValidSongId, resolveAudioUrl, searchAll, getHomeFeed, getAlbumById, getArtistById,
} = require('./catalog');
const themes = require('./themes');

const VERSION = '1.16.1';
const SERVER_VERSION = '1.0.0';

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlElement(name, value) {
  if (value === undefined || value === null) return '';
  if (Array.isArray(value)) return value.map((item) => xmlElement(name, item)).join('');
  if (typeof value === 'object') {
    const entries = Object.entries(value);
    const attributes = entries
      .filter(([, childValue]) => childValue !== null && typeof childValue !== 'object')
      .map(([attribute, childValue]) => ` ${attribute}="${xmlEscape(childValue)}"`)
      .join('');
    const children = entries
      .filter(([, childValue]) => childValue !== null && typeof childValue === 'object')
      .map(([childName, childValue]) => xmlElement(childName, childValue))
      .join('');
    return children
      ? `<${name}${attributes}>${children}</${name}>`
      : `<${name}${attributes}/>`;
  }
  return `<${name}>${xmlEscape(value)}</${name}>`;
}

function makeResponse(payload = {}, status = 'ok') {
  return {
    'subsonic-response': {
      status,
      version: VERSION,
      type: 'Mehfil',
      serverVersion: SERVER_VERSION,
      ...payload,
    },
  };
}

function sendResponse(reply, request, payload = {}, status = 'ok', httpStatus = 200) {
  const response = makeResponse(payload, status);
  reply.code(httpStatus);

  if (request.query.f === 'xml') {
    return reply.type('application/xml; charset=utf-8')
      .send(`<?xml version="1.0" encoding="UTF-8"?>${xmlElement('subsonic-response', response['subsonic-response'])}`);
  }

  return reply.type('application/json; charset=utf-8').send(response);
}

function sendError(reply, request, code, message, httpStatus = 200) {
  return sendResponse(reply, request, {
    error: { code, message },
  }, 'failed', httpStatus);
}

async function authenticate(request, reply) {
  const { u: username, t: token, s: salt, p: passwordParam } = request.query;
  if (typeof username !== 'string' || !username) {
    return sendError(reply, request, 40, 'Wrong username or password', 401);
  }

  const user = db.prepare(`
    SELECT username, subsonic_password, is_active
    FROM users WHERE username = ?
  `).get(username);
  if (!user) return sendError(reply, request, 40, 'Wrong username or password', 401);
  if (user.is_active === 0) return sendError(reply, request, 40, 'Wrong username or password', 401);

  const subsonicPassword = user.subsonic_password || '';
  if (typeof token === 'string' && typeof salt === 'string' && salt.length > 0) {
    if (!/^[a-fA-F0-9]{32}$/i.test(token)) {
      return sendError(reply, request, 40, 'Wrong username or password', 401);
    }
    const expectedToken = crypto.createHash('md5')
      .update(subsonicPassword + salt)
      .digest('hex');
    if (token.toLowerCase() !== expectedToken.toLowerCase()) {
      return sendError(reply, request, 40, 'Wrong username or password', 401);
    }
    db.prepare('UPDATE users SET last_active_at = ? WHERE username = ?').run(Date.now(), username);
    return;
  }

  if (typeof passwordParam === 'string') {
    let pass = passwordParam;
    if (passwordParam.startsWith('enc:')) {
      try {
        pass = Buffer.from(passwordParam.slice(4), 'hex').toString('utf8');
      } catch {
        return sendError(reply, request, 40, 'Wrong username or password', 401);
      }
    }
    if (pass !== subsonicPassword) {
      return sendError(reply, request, 40, 'Wrong username or password', 401);
    }
    db.prepare('UPDATE users SET last_active_at = ? WHERE username = ?').run(Date.now(), username);
    return;
  }

  return sendError(reply, request, 40, 'Wrong username or password', 401);
}

function findTheme(id) {
  return themes.find((theme) => theme.id === id);
}

function asSong(track, albumId = track.albumId, albumName = track.album, index = 1, year = 0) {
  const artistName = track.artist || 'Unknown Artist';
  const title = track.title || 'Unknown Track';
  return {
    id: track.videoId,
    parent: albumId || track.videoId,
    isDir: false,
    title,
    name: title,
    album: albumName || 'Unknown Album',
    artist: artistName,
    albumId: albumId || track.albumId || track.videoId,
    artistId: track.artistId || undefined,
    track: index,
    year,
    genre: 'Music',
    contentType: 'audio/mp4',
    coverArt: albumId ? `album:${albumId}` : track.videoId,
    size: 5000000,
    suffix: 'm4a',
    duration: track.duration || 0,
    bitRate: 160,
    path: `${artistName}/${albumName}/${title}.m4a`,
    isVideo: false,
    created: new Date().toISOString(),
    type: 'music',
  };
}

function asAlbum(album) {
  return {
    id: album.id,
    name: album.title,
    title: album.title,
    album: album.title,
    artist: album.primaryArtists,
    artistId: album.primaryArtistId || undefined,
    songCount: album.songs?.length || album.songCount || 0,
    duration: (album.songs || []).reduce((total, song) => total + (song.duration || 0), 0),
    year: album.year || 0,
    genre: 'Music',
    created: new Date().toISOString(),
    playCount: 0,
    coverArt: `album:${album.id}`,
  };
}

async function getThemeTracks(theme) {
  const queries = theme.queries.length
    ? theme.queries
    : ['top hits 2024', 'trending songs', 'popular music', 'chart hits', 'viral songs'];
  const resultSets = await Promise.all(queries.map((query) => search(query, 10)));
  const seen = new Set();
  const tracks = [];
  for (const results of resultSets) {
    for (const track of results) {
      if (seen.has(track.videoId)) continue;
      seen.add(track.videoId);
      tracks.push(track);
      if (tracks.length >= 25) return tracks;
    }
  }
  return tracks;
}

function coverArtFile(theme) {
  const relativePath = theme.background.replace(/^\/+/, '');
  const roots = [
    path.join(__dirname, 'public'),
    path.join(__dirname, 'frontend', 'public'),
  ];

  for (const root of roots) {
    const candidate = path.resolve(root, relativePath);
    if (candidate.startsWith(`${path.resolve(root)}${path.sep}`)
      && fs.existsSync(candidate)
      && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

async function streamProxy(request, reply, songId) {
  if (!isValidSongId(songId)) {
    return sendError(reply, request, 10, 'Invalid or missing parameter: id');
  }
  try {
    return reply.redirect(await resolveAudioUrl(songId));
  } catch (error) {
    request.log.error({ err: error }, 'Subsonic audio redirect failed');
    return sendError(reply, request, 0, 'Unable to resolve audio stream', 502);
  }
}

async function redirectThumbnail(request, reply, songId) {
  if (!isValidSongId(songId)) {
    return sendError(reply, request, 70, 'Cover art not found');
  }
  try {
    const track = await resolveSong(songId);
    if (!track.thumbnail) return sendError(reply, request, 70, 'Cover art not found');
    return reply.redirect(track.thumbnail);
  } catch (error) {
    request.log.error({ err: error }, 'Subsonic artwork redirect failed');
    return sendError(reply, request, 70, 'Cover art not found');
  }
}

module.exports = async function subsonicPlugin(fastify, opts) {
  fastify.addHook('preHandler', authenticate);

  fastify.get('/rest/:method', async (request, reply) => {
    const method = request.params.method.replace(/\.view$/, '');
    const id = typeof request.query.id === 'string' ? request.query.id : '';

    if (method === 'stream') {
      return streamProxy(request, reply, id);
    }

    try {
      switch (method) {
        case 'ping':
          return sendResponse(reply, request);
        case 'getMusicFolders':
          return sendResponse(reply, request, {
            musicFolders: {
              musicFolder: [{ id: '1', name: 'Mehfil' }],
            },
          });
        case 'getArtists':
          return sendResponse(reply, request, {
            artists: {
              index: [{
                name: '#',
                artist: themes.map((theme) => ({
                  id: theme.id,
                  name: theme.name,
                  albumCount: 1,
                  coverArt: theme.id,
                })),
              }],
            },
          });
        case 'getArtist': {
          // Try real JioSaavn artist first; fall back to theme
          const theme = findTheme(id);
          if (!theme) {
            try {
              const artist = await getArtistById(id);
              const albumObjs = [...artist.topAlbums, ...artist.singles].map((album) => ({
                ...asAlbum(album),
                artist: artist.name,
                artistId: artist.id,
              }));
              return sendResponse(reply, request, {
                artist: {
                  id: artist.id,
                  name: artist.name,
                  albumCount: albumObjs.length,
                  coverArt: `artist:${artist.id}`,
                  album: albumObjs,
                },
              });
            } catch {
              return sendError(reply, request, 70, 'Artist not found');
            }
          }
          const queries = theme.queries.length
            ? theme.queries
            : ['top hits 2024', 'trending songs', 'popular music', 'chart hits', 'viral songs'];
          const tracks = await search(queries[0], 10);
          const duration = tracks.reduce((total, track) => total + (track.duration || 0), 0);
          return sendResponse(reply, request, {
            artist: {
              id: theme.id,
              name: theme.name,
              albumCount: 1,
              coverArt: theme.id,
              album: [{
                id: theme.id,
                name: theme.name,
                title: theme.name,
                album: theme.name,
                artist: theme.name,
                artistId: theme.id,
                coverArt: theme.id,
                songCount: tracks.length,
                duration,
                year: 2024,
                genre: 'Music',
                created: new Date().toISOString(),
                playCount: 0,
              }],
            },
          });
        }
        case 'getAlbum': {
          // Try real JioSaavn album first; fall back to theme
          const theme = findTheme(id);
          if (!theme) {
            try {
              const album = await getAlbumById(id);
              return sendResponse(reply, request, {
                album: {
                  ...asAlbum(album),
                  song: album.songs.map((song, index) => asSong(song, album.id, album.title, index + 1, album.year)),
                },
              });
            } catch {
              return sendError(reply, request, 70, 'Album not found');
            }
          }
          const tracks = await getThemeTracks(theme);
          const duration = tracks.reduce((total, track) => total + (track.duration || 0), 0);
          return sendResponse(reply, request, {
            album: {
              id: theme.id,
              name: theme.name,
              title: theme.name,
              album: theme.name,
              artist: theme.name,
              artistId: theme.id,
              songCount: tracks.length,
              duration,
              year: 2024,
              genre: 'Music',
              created: new Date().toISOString(),
              playCount: 0,
              coverArt: theme.id,
              song: tracks.map((track) => asSong(track, theme.id, theme.name)),
            },
          });
        }
        case 'getAlbumList2': {
          const type = typeof request.query.type === 'string'
            ? request.query.type
            : 'alphabeticalByName';
          const requestedSize = Number.parseInt(request.query.size, 10);
          const size = Number.isInteger(requestedSize) && requestedSize >= 0
            ? requestedSize
            : 20;
          const requestedOffset = Number.parseInt(request.query.offset, 10);
          const offset = Number.isInteger(requestedOffset) && requestedOffset >= 0
            ? requestedOffset
            : 0;
          const feed = await getHomeFeed();
          const albums = feed.trendingAlbums.map(asAlbum);
          void type;
          return sendResponse(reply, request, {
            albumList2: {
              album: albums.slice(offset, offset + size),
            },
          });
        }
        case 'getPlaylists':
          return sendResponse(reply, request, {
            playlists: { playlist: [] },
          });
        case 'getStarred2':
          return sendResponse(reply, request, {
            starred2: {},
          });
        case 'reportPlayback':
        case 'scrobble':
          return sendResponse(reply, request, {});
        case 'getRandomSongs': {
          const requestedSize = Number.parseInt(request.query.size, 10);
          const size = Number.isInteger(requestedSize) && requestedSize > 0
            ? Math.min(requestedSize, 50)
            : 20;
          const tracks = await search('lofi', size);
          return sendResponse(reply, request, {
            randomSongs: {
              song: tracks.map((track) => asSong(track, 'appana-gana', 'Appana Gana')),
            },
          });
        }
        case 'search3': {
          const query = typeof request.query.query === 'string' ? request.query.query.trim() : '';
          if (!query) return sendError(reply, request, 10, 'Invalid or missing parameter: query');

          const songCount = Math.max(0, Number.parseInt(request.query.songCount, 10) || 20);
          const songOffset = Math.max(0, Number.parseInt(request.query.songOffset, 10) || 0);
          const artistCount = Math.max(0, Number.parseInt(request.query.artistCount, 10) || 20);
          const artistOffset = Math.max(0, Number.parseInt(request.query.artistOffset, 10) || 0);
          const albumCount = Math.max(0, Number.parseInt(request.query.albumCount, 10) || 20);
          const albumOffset = Math.max(0, Number.parseInt(request.query.albumOffset, 10) || 0);
          const results = await searchAll(query);
          return sendResponse(reply, request, {
            searchResult3: {
              song: results.songs.slice(songOffset, songOffset + songCount)
                .map((track) => asSong(track)),
              artist: results.artists.slice(artistOffset, artistOffset + artistCount)
                .map((artist) => ({
                  id: artist.id,
                  name: artist.name,
                  albumCount: 0,
                  coverArt: `artist:${artist.id}`,
                })),
              album: results.albums.slice(albumOffset, albumOffset + albumCount)
                .map(asAlbum),
            },
          });
        }
        case 'getCoverArt': {
          const theme = findTheme(id);
          if (theme) {
            const file = coverArtFile(theme);
            if (!file) return sendError(reply, request, 70, 'Cover art not found');
            const extension = path.extname(file).toLowerCase();
            const contentType = extension === '.png'
              ? 'image/png'
              : extension === '.webp'
                ? 'image/webp'
                : 'image/jpeg';
            return reply.type(contentType).send(fs.createReadStream(file));
          }
          if (id.startsWith('album:')) {
            try {
              const album = await getAlbumById(id.slice(6));
              if (!album.artwork) return sendError(reply, request, 70, 'Cover art not found');
              return reply.redirect(album.artwork);
            } catch (error) {
              request.log.warn({ err: error }, 'Subsonic album artwork unavailable');
              return sendError(reply, request, 70, 'Cover art not found');
            }
          }
          if (id.startsWith('artist:')) {
            try {
              const artist = await getArtistById(id.slice(7));
              if (!artist.image) return sendError(reply, request, 70, 'Cover art not found');
              return reply.redirect(artist.image);
            } catch (error) {
              request.log.warn({ err: error }, 'Subsonic artist artwork unavailable');
              return sendError(reply, request, 70, 'Cover art not found');
            }
          }
          if (isValidSongId(id)) {
            return redirectThumbnail(request, reply, id);
          }
          return sendError(reply, request, 70, 'Cover art not found');
        }
        default:
          return sendError(reply, request, 70, 'The requested data was not found');
      }
    } catch (error) {
      request.log.error({ err: error }, `Subsonic ${method} request failed`);
      return sendError(reply, request, 0, 'Internal server error', 500);
    }
  });
};
