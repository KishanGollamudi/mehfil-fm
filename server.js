'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const bcrypt = require('bcrypt');
const Fastify = require('fastify');
const cookie = require('@fastify/cookie');
const formbody = require('@fastify/formbody');
const fastifyStatic = require('@fastify/static');

const db = require('./db');
const themes = require('./themes');
const { search } = require('./jiosaavn');
const {
  isValidSongId, resolveAudioUrl,
  getHomeFeed, searchAll, getAlbumById, getArtistById, getPlaylistById, getRecommendations,
} = require('./catalog');

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;
const AUTH_RATE_LIMIT_MS = 15 * 60 * 1000;
const AUTH_RATE_LIMIT_MAX = 10;
const ALLOW_PUBLIC_REGISTRATION = process.env.ALLOW_PUBLIC_REGISTRATION === 'true';
const ROOT_ADMIN = process.env.ADMIN_USERNAME || 'KishanGollamudi';

const authAttempts = new Map();
const lyricsCache = new Map();

// ── Session helpers ──────────────────────────────────────────────────────────

function createSession(userId) {
  const now = Date.now();
  const sid = crypto.randomBytes(32).toString('hex');
  db.prepare(`
    INSERT INTO sessions (id, user_id, created_at, expires_at)
    VALUES (?, ?, ?, ?)
  `).run(sid, userId, now, now + SESSION_TTL_MS);
  return sid;
}

function getSession(sid) {
  if (typeof sid !== 'string' || !sid) return null;
  const session = db.prepare(`
    SELECT sessions.user_id, sessions.expires_at, users.username, users.role, users.is_active
    FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.id = ?
  `).get(sid);
  if (!session) return null;
  if (session.expires_at <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(sid);
    return null;
  }
  if (session.is_active === 0) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(sid);
    return null;
  }
  return { id: session.user_id, username: session.username, role: session.role };
}

// ── Rate limiting ────────────────────────────────────────────────────────────

function enforceAuthRateLimit(request, reply) {
  const now = Date.now();
  for (const [ip, attempt] of authAttempts) {
    if (attempt.resetAt <= now) authAttempts.delete(ip);
  }
  const ip = request.ip;
  let attempt = authAttempts.get(ip);
  if (!attempt || attempt.resetAt <= now) {
    attempt = { count: 0, resetAt: now + AUTH_RATE_LIMIT_MS };
    authAttempts.set(ip, attempt);
  }
  attempt.count += 1;
  if (attempt.count > AUTH_RATE_LIMIT_MAX) {
    const retryAfter = Math.max(1, Math.ceil((attempt.resetAt - now) / 1000));
    reply.header('Retry-After', String(retryAfter));
    reply.code(429).send({ error: 'Too many authentication attempts' });
    return true;
  }
  return false;
}

// ── Auth middleware ──────────────────────────────────────────────────────────

async function requireAuth(request, reply) {
  const user = getSession(request.cookies.sid);
  if (!user) return reply.code(401).send({ error: 'Authentication required' });
  request.user = user;
}

async function requireAdmin(request, reply) {
  const user = getSession(request.cookies.sid);
  if (!user) return reply.code(401).send({ error: 'Authentication required' });
  if (user.role !== 'admin') return reply.code(403).send({ error: 'Admin access required' });
  request.user = user;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function validTrackInput(body) {
  return body && typeof body === 'object' && isValidSongId(body.videoId) &&
    typeof body.title === 'string' && body.title.trim().length > 0 &&
    typeof body.artist === 'string';
}

// ── Server factory ───────────────────────────────────────────────────────────

async function createServer() {
  const app = Fastify({ logger: true });
  const publicDirectory = path.join(__dirname, 'public');
  fs.mkdirSync(publicDirectory, { recursive: true });

  app.register(cookie);
  app.register(formbody);

  // ── Health ─────────────────────────────────────────────────────────────────

  app.get('/health', async () => ({ status: 'ok', uptime: process.uptime() }));

  // ── Stream / proxy ─────────────────────────────────────────────────────────

  async function resolveStreamId(request, reply) {
    const id = request.params?.id || request.query?.id || request.query?.videoId;
    if (!id || !isValidSongId(id)) {
      reply.code(400).send({ error: 'Invalid song ID' });
      return null;
    }
    let title = '';
    let artist = '';
    request.log.info({ id }, 'Resolving audio stream');
    try {
      return await resolveAudioUrl(id, {
        title: request.query?.title || request.query?.track || '',
        artist: request.query?.artist || '',
        duration: request.query?.duration || 0,
        onTrackResolved: (track) => {
          title = track.title;
          artist = track.artist;
          request.log.info({ id, title, artist }, 'Resolved stream track metadata');
        },
        onProviderFailure: (failure) => {
          request.log.warn({
            id,
            title,
            artist,
            provider: failure.provider,
            stage: failure.stage,
            status: failure.status,
            reason: failure.reason,
          }, 'Audio provider resolution failed');
        },
      });
    } catch (error) {
      title = error.track?.title || title;
      artist = error.track?.artist || artist;
      const failures = error.failures || [];
      const reason = failures.length
        ? failures.map((failure) => (
          `${failure.provider} ${failure.stage}: ${failure.reason}${failure.status ? ` (HTTP ${failure.status})` : ''}`
        )).join('; ').slice(0, 500)
        : error.message || 'All audio providers failed';
      request.log.error({ id, title, artist, failures, err: error }, 'Unable to resolve audio stream');
      reply.code(502).send({ error: 'Unable to resolve audio stream', reason });
      return null;
    }
  }

  async function redirectStream(request, reply) {
    const result = await resolveStreamId(request, reply);
    if (!result) return reply;
    if (typeof result === 'object' && result.type === 'youtube' && result.videoId) {
      // Return JSON for YouTube fallback, especially when Accept: application/json
      return reply.code(200).send({ type: 'youtube', videoId: result.videoId });
    }
    // For 302 redirects, always redirect
    return reply.redirect(result);
  }

  app.get('/stream', redirectStream);
  app.get('/stream/:id', redirectStream);
  app.get('/api/stream', redirectStream);
  app.get('/api/stream/:id', redirectStream);

  async function proxyStream(request, reply) {
    const id = request.params?.id || request.query?.id || request.query?.videoId;
    if (!id || !isValidSongId(id)) return reply.code(400).send({ error: 'Invalid song ID' });
    try {
      const audioUrl = await resolveStreamId(request, reply);
      if (!audioUrl) return reply;
      const headers = {};
      const range = request.headers.range;
      if (range) headers.Range = range;
      const upstream = await fetch(audioUrl, { headers });
      if (!upstream.ok) {
        const reason = `Audio upstream returned HTTP ${upstream.status}`;
        request.log.error({ id, status: upstream.status }, reason);
        return reply.code(502).send({ error: 'Unable to proxy audio stream', reason });
      }
      reply.header('Content-Type', upstream.headers.get('content-type') || 'audio/mp4');
      reply.header('Accept-Ranges', 'bytes');
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) reply.header('Content-Range', contentRange);
      const contentLength = upstream.headers.get('content-length');
      if (contentLength) reply.header('Content-Length', contentLength);
      reply.code(upstream.status);
      return reply.send(upstream.body);
    } catch (error) {
      request.log.error({ err: error }, 'Unable to proxy JioSaavn audio URL');
      return reply.code(502).send({
        error: 'Unable to proxy audio stream',
        reason: error.message || 'Audio proxy request failed',
      });
    }
  }

  app.get('/proxy-stream', proxyStream);
  app.get('/proxy-stream/:id', proxyStream);

  // ── Auth ───────────────────────────────────────────────────────────────────

  app.post('/api/auth/signup', async (request, reply) => {
    if (!ALLOW_PUBLIC_REGISTRATION) {
      return reply.code(403).send({ error: 'Public registration is disabled' });
    }
    if (enforceAuthRateLimit(request, reply)) return;
    const { username, password } = request.body || {};
    if (typeof username !== 'string' || !/^[a-zA-Z0-9_]{3,32}$/.test(username) ||
        typeof password !== 'string' || password.length < 8) {
      return reply.code(400).send({ error: 'Username must be 3-32 chars, password 8+ chars' });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    let result;
    try {
      result = db.prepare(`
        INSERT INTO users (username, password_hash, subsonic_password, role, is_active, created_at)
        VALUES (?, ?, ?, 'user', 1, ?)
      `).run(username, passwordHash, password, Date.now());
    } catch (error) {
      if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return reply.code(409).send({ error: 'Username already exists' });
      }
      throw error;
    }
    const user = { id: Number(result.lastInsertRowid), username, role: 'user' };
    const sid = createSession(user.id);
    reply.setCookie('sid', sid, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: SESSION_COOKIE_MAX_AGE });
    return reply.code(201).send({ user });
  });

  app.post('/api/auth/login', async (request, reply) => {
    if (enforceAuthRateLimit(request, reply)) return;
    const { username, password } = request.body || {};
    if (typeof username !== 'string' || typeof password !== 'string') {
      return reply.code(400).send({ error: 'Credentials required' });
    }
    const userRow = db.prepare(`
      SELECT id, username, password_hash, role, is_active FROM users WHERE username = ?
    `).get(username);

    // Timing-safe: always run bcrypt even on unknown user to prevent timing attacks
    const hashToCheck = userRow ? userRow.password_hash : '$2b$10$invalidhashpaddingtomatchbcryptlength000000000000000000';
    const match = await bcrypt.compare(password, hashToCheck);

    if (!userRow || !match) {
      return reply.code(401).send({ error: 'Invalid username or password' });
    }
    if (userRow.is_active === 0) {
      return reply.code(403).send({ error: 'Account suspended' });
    }
    db.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').run(Date.now(), userRow.id);
    const sid = createSession(userRow.id);
    reply.setCookie('sid', sid, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: SESSION_COOKIE_MAX_AGE });
    return reply.send({ user: { id: userRow.id, username: userRow.username, role: userRow.role } });
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const sid = request.cookies.sid;
    if (sid) db.prepare('DELETE FROM sessions WHERE id = ?').run(sid);
    reply.clearCookie('sid', { path: '/' });
    return reply.send({ ok: true });
  });

  app.get('/api/auth/me', async (request, reply) => {
    const user = getSession(request.cookies.sid);
    if (!user) return reply.code(401).send({ error: 'Authentication required' });
    return reply.send({ user });
  });

  // ── Admin ──────────────────────────────────────────────────────────────────

  app.get('/api/admin/users', { preHandler: requireAdmin }, async () => {
    const users = db.prepare(`
      SELECT id, username, role, is_active, last_active_at, created_at
      FROM users ORDER BY created_at ASC
    `).all();
    return { users };
  });

  app.post('/api/admin/users', { preHandler: requireAdmin }, async (request, reply) => {
    const { username, password } = request.body || {};
    if (typeof username !== 'string' || !/^[a-zA-Z0-9_]{3,32}$/.test(username) ||
        typeof password !== 'string' || password.length < 8) {
      return reply.code(400).send({ error: 'Username must be 3-32 chars, password 8+ chars' });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    let result;
    try {
      result = db.prepare(`
        INSERT INTO users (username, password_hash, subsonic_password, role, is_active, created_at)
        VALUES (?, ?, ?, 'user', 1, ?)
      `).run(username, passwordHash, password, Date.now());
    } catch (error) {
      if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return reply.code(409).send({ error: 'Username already exists' });
      }
      throw error;
    }
    return reply.code(201).send({ user: { id: Number(result.lastInsertRowid), username, role: 'user', is_active: 1 } });
  });

  app.patch('/api/admin/users/:id/status', { preHandler: requireAdmin }, async (request, reply) => {
    const userId = Number(request.params.id);
    const target = db.prepare('SELECT id, username, role FROM users WHERE id = ?').get(userId);
    if (!target) return reply.code(404).send({ error: 'User not found' });
    if (target.username === ROOT_ADMIN) {
      return reply.code(403).send({ error: 'Cannot modify the root admin account' });
    }

    const { is_active, password } = request.body || {};

    if (typeof password === 'string') {
      if (password.length < 8) return reply.code(400).send({ error: 'Password must be 8+ chars' });
      const passwordHash = await bcrypt.hash(password, 10);
      db.prepare('UPDATE users SET password_hash = ?, subsonic_password = ? WHERE id = ?')
        .run(passwordHash, password, userId);
    }

    if (typeof is_active === 'number' || typeof is_active === 'boolean') {
      const active = is_active ? 1 : 0;
      db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(active, userId);
      // Kill all sessions for suspended users immediately
      if (active === 0) {
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
      }
    }

    return reply.send({ ok: true });
  });

  app.delete('/api/admin/users/:id', { preHandler: requireAdmin }, async (request, reply) => {
    const userId = Number(request.params.id);
    const target = db.prepare('SELECT id, username FROM users WHERE id = ?').get(userId);
    if (!target) return reply.code(404).send({ error: 'User not found' });
    if (target.username === ROOT_ADMIN) {
      return reply.code(403).send({ error: 'Cannot delete the root admin account' });
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    return reply.send({ ok: true });
  });

  app.post('/api/admin/users/purge-unwanted', { preHandler: requireAdmin }, async (request, reply) => {
    const result = db.prepare(`
      DELETE FROM users WHERE role != 'admin' AND username != ?
    `).run(ROOT_ADMIN);
    return reply.send({ deleted: result.changes });
  });

  // ── Themes ─────────────────────────────────────────────────────────────────

  app.get('/api/themes', { preHandler: requireAuth }, async () => ({
    themes: themes.map(({ queries, ...theme }) => theme),
  }));

  app.get('/api/themes/:id/tracks', { preHandler: requireAuth }, async (request, reply) => {
    const theme = themes.find((item) => item.id === request.params.id);
    if (!theme || theme.searchable) return reply.code(404).send({ error: 'Theme not found' });
    const settled = await Promise.allSettled(theme.queries.map((query) => search(query)));
    const seen = new Set();
    const tracks = [];
    for (const { status, value, reason } of settled) {
      if (status === 'rejected') {
        request.log.warn({ err: reason }, 'Theme search query failed');
        continue;
      }
      for (const track of value) {
        if (!seen.has(track.videoId)) { seen.add(track.videoId); tracks.push(track); }
        if (tracks.length >= 25) break;
      }
      if (tracks.length >= 25) break;
    }
    return reply.send({ theme: { ...theme, queries: undefined }, tracks });
  });

  app.get('/api/lyrics', { preHandler: requireAuth }, async (request, reply) => {
    const track = typeof request.query.track === 'string' ? request.query.track.trim() : '';
    const artist = typeof request.query.artist === 'string' ? request.query.artist.trim() : '';
    const album = typeof request.query.album === 'string' ? request.query.album.trim() : '';
    const duration = typeof request.query.duration === 'string' ? request.query.duration.trim() : '';
    if (!track || !artist) return reply.code(400).send({ error: 'Track and artist are required' });

    for (const [key, entry] of lyricsCache) {
      if (entry.expiresAt <= Date.now()) lyricsCache.delete(key);
    }
    const cacheKey = JSON.stringify([track, artist, album, duration]);
    const cached = lyricsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value ? reply.send(cached.value) : reply.code(404).send({ error: 'Lyrics not found' });
    }
    if (cached) lyricsCache.delete(cacheKey);

    try {
      const headers = { 'User-Agent': 'mehfil-fm/1.0' };
      const params = new URLSearchParams({ track, artist });
      if (album) params.set('album', album);
      if (duration) params.set('duration', duration);
      let response = await fetch(`https://lrclib.net/api/get?${params}`, { headers });
      if (response.status === 404) {
        response = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(`${track} ${artist}`)}`, { headers });
      }
      if (!response.ok) {
        if (response.status === 404) {
          lyricsCache.set(cacheKey, { value: null, expiresAt: Date.now() + 24 * 60 * 60_000 });
          return reply.code(404).send({ error: 'Lyrics not found' });
        }
        return reply.code(502).send({ error: 'Lyrics service unavailable' });
      }
      const payload = await response.json();
      const items = Array.isArray(payload) ? payload : [payload];
      const item = items.find((entry) => entry && (
        entry.instrumental || entry.plainLyrics || entry.syncedLyrics
      ));
      const hasLyrics = Boolean(item);
      const lyrics = hasLyrics && {
        plainLyrics: item.plainLyrics || '',
        syncedLyrics: item.syncedLyrics || '',
        instrumental: Boolean(item.instrumental),
      };
      lyricsCache.set(cacheKey, {
        value: lyrics,
        expiresAt: Date.now() + 24 * 60 * 60_000,
      });
      if (!lyrics) return reply.code(404).send({ error: 'Lyrics not found' });
      return reply.send(lyrics);
    } catch (error) {
      request.log.error({ err: error }, 'Lyrics lookup failed');
      return reply.code(502).send({ error: 'Lyrics service unavailable' });
    }
  });

  app.get('/api/live-radio', { preHandler: requireAuth }, async (request, reply) => {
    const tag = typeof request.query.tag === 'string' ? request.query.tag.trim() : '';
    if (!tag) return reply.code(400).send({ error: 'Radio tag is required' });
    try {
      const params = new URLSearchParams({
        tag,
        limit: '15',
        hidebroken: 'true',
        order: 'votes',
        reverse: 'true',
      });
      const response = await fetch(
        `https://de1.api.radio-browser.info/json/stations/search?${params}`,
        { headers: { 'User-Agent': 'mehfil-fm/1.0' } },
      );
      if (!response.ok) return reply.code(502).send({ error: 'Radio service unavailable' });
      const stations = await response.json();
      return reply.send(stations.map((station) => ({
        id: station.stationuuid || '',
        name: station.name || '',
        streamUrl: station.url_resolved || '',
        artworkUrl: station.favicon || '',
        countrycode: station.countrycode || '',
        bitrate: Number(station.bitrate) || 0,
      })));
    } catch (error) {
      request.log.error({ err: error }, 'Live radio lookup failed');
      return reply.code(502).send({ error: 'Radio service unavailable' });
    }
  });

  // ── Catalog ────────────────────────────────────────────────────────────────

  app.get('/api/home', { preHandler: requireAuth }, async (request, reply) => {
    try {
      return reply.send(await getHomeFeed());
    } catch (error) {
      request.log.error({ err: error }, 'Home feed failed');
      return reply.code(502).send({ error: 'Unable to load home feed' });
    }
  });

  app.get('/api/search', { preHandler: requireAuth }, async (request, reply) => {
    const query = typeof request.query.q === 'string' ? request.query.q.trim() : '';
    if (!query) return reply.code(400).send({ error: 'Search query is required' });
    try {
      return reply.send(await searchAll(query));
    } catch (error) {
      request.log.error({ err: error }, 'Search failed');
      return reply.code(502).send({ error: 'Search unavailable' });
    }
  });

  app.get('/api/album/:id', { preHandler: requireAuth }, async (request, reply) => {
    try {
      return reply.send(await getAlbumById(request.params.id));
    } catch (error) {
      request.log.error({ err: error }, 'Album fetch failed');
      const notFound = error.message === 'Album not found';
      return reply.code(notFound ? 404 : 502).send({
        error: notFound ? 'Album not found' : 'Unable to load album',
      });
    }
  });

  app.get('/api/artist/:id', { preHandler: requireAuth }, async (request, reply) => {
    try {
      return reply.send(await getArtistById(request.params.id));
    } catch (error) {
      request.log.error({ err: error }, 'Artist fetch failed');
      const notFound = error.message === 'Artist not found';
      return reply.code(notFound ? 404 : 502).send({
        error: notFound ? 'Artist not found' : 'Unable to load artist',
      });
    }
  });

  app.get('/api/playlist/:id', { preHandler: requireAuth }, async (request, reply) => {
    try {
      return reply.send(await getPlaylistById(request.params.id));
    } catch (error) {
      request.log.error({ err: error }, 'Playlist fetch failed');
      const notFound = error.message === 'Playlist not found';
      return reply.code(notFound ? 404 : 502).send({
        error: notFound ? 'Playlist not found' : 'Unable to load playlist',
      });
    }
  });

  app.get('/api/radio/:songId', { preHandler: requireAuth }, async (request, reply) => {
    if (!isValidSongId(request.params.songId)) {
      return reply.code(400).send({ error: 'Invalid song ID' });
    }
    const context = {};
    for (const key of ['language', 'artist', 'genre', 'mood']) {
      const value = request.query[key];
      if (typeof value === 'string') context[key] = value.trim().slice(0, 100);
    }
    try {
      return reply.send({ tracks: await getRecommendations(request.params.songId, context) });
    } catch (error) {
      request.log.error({ err: error }, 'Radio fetch failed');
      return reply.code(502).send({ error: 'Radio unavailable' });
    }
  });

  // ── Playlists ──────────────────────────────────────────────────────────────

  app.get('/api/playlists', { preHandler: requireAuth }, async (request) => {
    const playlists = db.prepare(`
      SELECT id, name, created_at FROM playlists WHERE user_id = ? ORDER BY created_at DESC
    `).all(request.user.id);
    return { playlists };
  });

  app.post('/api/playlists', { preHandler: requireAuth }, async (request, reply) => {
    const name = request.body && request.body.name;
    if (typeof name !== 'string' || name.trim().length < 1 || name.trim().length > 64) {
      return reply.code(400).send({ error: 'Name must be 1-64 chars' });
    }
    const result = db.prepare(`
      INSERT INTO playlists (user_id, name, created_at) VALUES (?, ?, ?)
    `).run(request.user.id, name.trim(), Date.now());
    const playlist = db.prepare('SELECT id, name, created_at FROM playlists WHERE id = ?')
      .get(result.lastInsertRowid);
    return reply.code(201).send({ playlist });
  });

  app.get('/api/playlists/:id', { preHandler: requireAuth }, async (request, reply) => {
    const playlist = db.prepare(`
      SELECT id, name, created_at FROM playlists WHERE id = ? AND user_id = ?
    `).get(request.params.id, request.user.id);
    if (!playlist) return reply.code(404).send({ error: 'Playlist not found' });
    const items = db.prepare('SELECT * FROM playlist_items WHERE playlist_id = ?').all(playlist.id);
    return reply.send({ playlist, items });
  });

  app.post('/api/playlists/:id/items', { preHandler: requireAuth }, async (request, reply) => {
    if (!validTrackInput(request.body)) return reply.code(400).send({ error: 'Invalid track details' });
    const result = db.prepare(`
      INSERT INTO playlist_items (playlist_id, video_id, title, artist, thumbnail, duration, added_at)
      SELECT id, ?, ?, ?, ?, ?, ? FROM playlists WHERE id = ? AND user_id = ?
    `).run(
      request.body.videoId, request.body.title, request.body.artist,
      request.body.thumbnail || null, request.body.duration || null,
      Date.now(), request.params.id, request.user.id,
    );
    if (result.changes === 0) return reply.code(404).send({ error: 'Playlist not found' });
    return reply.code(201).send({ item: { id: result.lastInsertRowid, ...request.body } });
  });

  app.delete('/api/playlists/:id/items/:itemId', { preHandler: requireAuth }, async (request, reply) => {
    const result = db.prepare(`
      DELETE FROM playlist_items WHERE id = ? AND playlist_id IN (
        SELECT id FROM playlists WHERE id = ? AND user_id = ?
      )
    `).run(request.params.itemId, request.params.id, request.user.id);
    if (result.changes === 0) return reply.code(404).send({ error: 'Item not found' });
    return reply.send({ ok: true });
  });

  app.delete('/api/playlists/:id', { preHandler: requireAuth }, async (request, reply) => {
    const result = db.prepare(`
      DELETE FROM playlists WHERE id = ? AND user_id = ?
    `).run(request.params.id, request.user.id);
    if (result.changes === 0) return reply.code(404).send({ error: 'Playlist not found' });
    return reply.send({ ok: true });
  });

  // ── Subsonic ───────────────────────────────────────────────────────────────

  await app.register(require('./subsonic'));

  // ── Static files ───────────────────────────────────────────────────────────

  app.register(fastifyStatic, {
    root: publicDirectory,
    prefix: '/',
    wildcard: true,
    index: ['index.html'],
    decorateReply: true,
  });

  app.setNotFoundHandler((request, reply) => {
    if (request.raw.url.startsWith('/api/') || request.raw.url.startsWith('/stream') ||
        request.raw.url.startsWith('/rest/')) {
      return reply.code(404).send({ error: 'Not Found' });
    }
    // Serve admin.html for /admin, index.html for everything else
    const url = request.raw.url.split('?')[0];
    const file = url === '/admin' || url === '/admin/' ? 'admin.html' : 'index.html';
    return reply.sendFile(file);
  });

  return app;
}

async function start() {
  const app = await createServer();
  const port = Number(process.env.PORT) || 3000;
  try {
    await app.listen({ port, host: '0.0.0.0' });
  } catch (error) {
    app.log.error(error);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  void start();
}

module.exports = { createServer, start, requireAuth };
