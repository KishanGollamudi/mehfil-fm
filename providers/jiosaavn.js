'use strict';

const jiosaavn = require('../jiosaavn');
const { normalizeTrack, normalizeAlbum, normalizeArtist } = require('./normalize');

function trackFromLegacy(track) {
  return normalizeTrack({
    id: track.id,
    source: 'jiosaavn',
    title: track.title,
    artist: track.primaryArtist || track.artist,
    album: track.album,
    year: track.year || 0,
    artworkUrl: track.coverArt || track.thumbnail,
    duration: track.duration,
    playCount: track.playCount,
  });
}

function albumFromLegacy(album) {
  return normalizeAlbum({
    id: album.id,
    source: 'jiosaavn',
    title: album.title,
    artist: album.primaryArtists,
    year: album.year,
    artworkUrl: album.artwork,
  });
}

function artistFromLegacy(artist) {
  return normalizeArtist({
    id: artist.id,
    source: 'jiosaavn',
    name: artist.name,
    artworkUrl: artist.image,
    playCount: artist.followerCount,
  });
}

async function search(query, { signal } = {}) {
  const result = await jiosaavn.searchAll(query, { signal });
  return {
    tracks: result.songs.map(trackFromLegacy).filter(Boolean),
    albums: result.albums.map(albumFromLegacy).filter(Boolean),
    artists: result.artists.map(artistFromLegacy).filter(Boolean),
    playlists: result.playlists,
    legacyTracks: result.songs,
    legacyAlbums: result.albums,
    legacyArtists: result.artists,
  };
}

async function home({ signal } = {}) {
  const feed = await jiosaavn.getHomeFeed({ signal });
  return {
    newReleases: feed.newReleases.map(albumFromLegacy).filter(Boolean),
    trendingAlbums: feed.trendingAlbums.map(albumFromLegacy).filter(Boolean),
    topCharts: feed.topCharts,
    curatedPlaylists: feed.curatedPlaylists,
    legacyAlbums: [...feed.newReleases, ...feed.trendingAlbums],
  };
}

module.exports = {
  name: 'jiosaavn',
  search,
  home,
  getAlbum: jiosaavn.getAlbumById,
  getArtist: jiosaavn.getArtistById,
  getPlaylist: jiosaavn.getPlaylistById,
  resolveTrack: jiosaavn.resolveAudioUrl,
};
