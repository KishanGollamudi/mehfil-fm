'use strict';

function providerId(source, id) {
  return source === 'jiosaavn' ? String(id) : `${source}__${id}`;
}

function normalizeTrack({
  id, source, title, artist, album = '', year = 0, artworkUrl = '', duration = 0, playCount = 0,
}) {
  if (!id || !source || !title) return null;
  return {
    id: providerId(source, id),
    source,
    title: String(title).trim(),
    artist: String(artist || 'Unknown Artist').trim(),
    album: String(album || '').trim(),
    year: Number(year) || 0,
    artworkUrl: String(artworkUrl || ''),
    duration: Number(duration) || 0,
    playCount: Number(playCount) || 0,
  };
}

function normalizeAlbum({
  id, source, title, artist = '', year = 0, artworkUrl = '', duration = 0, playCount = 0,
}) {
  return normalizeTrack({
    id, source, title, artist, album: title, year, artworkUrl, duration, playCount,
  });
}

function normalizeArtist({ id, source, name, artworkUrl = '', playCount = 0 }) {
  return normalizeTrack({
    id, source, title: name, artist: name, artworkUrl, playCount,
  });
}

function entityRank(entity) {
  const sourceBonus = entity.source === 'jiosaavn' || entity.source === 'deezer' ? 20 : 0;
  const lowQuality = /\b(cover|karaoke|tribute|recreated|remake|8d audio)\b/i.test(entity.title) ? -100 : 0;
  return (entity.year || 0) * 100 + sourceBonus + lowQuality;
}

function primaryArtist(artist) {
  return String(artist || '')
    .split(/\s*(?:,|&| feat\.?| ft\.?| featuring )\s*/i)[0]
    .trim();
}

function dedupeKey(track) {
  const normalize = (value) => String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  return `${normalize(track.title)}|${normalize(primaryArtist(track.artist))}`;
}

module.exports = {
  normalizeTrack, normalizeAlbum, normalizeArtist, providerId, primaryArtist, dedupeKey, entityRank,
};
