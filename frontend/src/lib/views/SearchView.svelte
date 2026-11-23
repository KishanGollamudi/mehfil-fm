<script>
  let { results, onNavigate, onPlay, onSaveTrack, onAlbum, notify } = $props();
  import * as api from '../api.js';
  import TrackActions from './TrackActions.svelte';

  function openTopResult() {
    const item = results.topQuery;
    if (!item) return;
    if (item.type === 'song') onPlay([item], 0);
    else onNavigate(item.type === 'artist' ? 'artist' : item.type === 'playlist' ? 'catalog-playlist' : 'album', item.id);
  }

  async function playTopResult() {
    const item = results.topQuery;
    try {
      const collection = item.type === 'playlist'
        ? await api.getCatalogPlaylist(item.id)
        : await api.getAlbum(item.id);
      if (collection.songs?.length) onPlay(collection.songs, 0);
      else notify(`No tracks are available for this ${item.type}.`);
    } catch (error) {
      notify(error.message);
    }
  }
</script>

{#if results.topQuery}
  <section class="search-section">
    <h2 class="section-title">Top Result</h2>
    <article class="top-result">
      {#if results.topQuery.artwork || results.topQuery.image || results.topQuery.thumbnail}
        <img src={results.topQuery.artwork || results.topQuery.image || results.topQuery.thumbnail} alt="" />
      {:else}
        <span class="top-placeholder">♫</span>
      {/if}
      <span class="top-copy">
        <strong>{results.topQuery.title || results.topQuery.name}</strong>
        <small>{results.topQuery.type === 'song' ? results.topQuery.artist : results.topQuery.type}</small>
      </span>
      <button class="top-result-open" aria-label={`Open ${results.topQuery.type} ${results.topQuery.title || results.topQuery.name}`} onclick={openTopResult}></button>
      {#if results.topQuery.type === 'album' || results.topQuery.type === 'playlist'}
        <button class="top-play" aria-label={`Play ${results.topQuery.title || results.topQuery.name}`} onclick={(event) => { event.stopPropagation(); void playTopResult(); }}>▶</button>
      {:else}
        <span class="top-play">▶</span>
      {/if}
    </article>
  </section>
{/if}

{#if results.songs?.length}
  <section class="search-section">
    <h2 class="section-title">Songs</h2>
    <div class="track-list">
      {#each results.songs as track, index (track.videoId)}
        <div
          class="track-row"
          role="button"
          tabindex="0"
          aria-label={`Play ${track.title}`}
          onclick={() => onPlay(results.songs, index)}
          onkeydown={(event) => {
            if (event.target === event.currentTarget && ['Enter', ' '].includes(event.key)) {
              event.preventDefault();
              onPlay(results.songs, index);
            }
          }}
        >
          <span class="track-art">
            {#if track.thumbnail}<img src={track.thumbnail} alt="" loading="lazy" />{:else}<span>♪</span>{/if}
          </span>
          <span class="track-copy">
            <span class="track-title">{track.title}</span>
            <span class="track-artist">
              {#if track.artistId}
                <button class="inline-link" onclick={(event) => { event.stopPropagation(); onNavigate('artist', track.artistId); }}>{track.artist}</button>
              {:else}{track.artist}{/if}
            </span>
          </span>
          {#if track.albumId || track.album}
            <button class="inline-link album-link" onclick={(event) => { event.stopPropagation(); onAlbum(track); }}>{track.album}</button>
          {/if}
          <button class="row-action" aria-label={`Save ${track.title}`} onclick={(event) => { event.stopPropagation(); onSaveTrack(track, event); }}>＋</button>
          <TrackActions track={track} onAlbum={onAlbum} onArtist={(item) => onNavigate('artist', item.artistId)} />
        </div>
      {/each}
    </div>
  </section>
{/if}

{#if results.artists?.length}
  <section class="search-section">
    <h2 class="section-title">Artists</h2>
    <div class="entity-row">
      {#each results.artists as artist (artist.id)}
        <button class="entity-card artist-card" onclick={() => onNavigate('artist', artist.id)}>
          {#if artist.image}<img src={artist.image} alt="" loading="lazy" />{:else}<span class="artist-placeholder">♪</span>{/if}
          <strong>{artist.name}</strong>
          <small>Artist</small>
        </button>
      {/each}
    </div>
  </section>
{/if}

{#if results.albums?.length}
  <section class="search-section">
    <h2 class="section-title">Albums</h2>
    <div class="entity-row">
      {#each results.albums as album (album.id)}
        <button class="entity-card" onclick={() => onNavigate('album', album.id)}>
          <img src={album.artwork} alt="" loading="lazy" />
          <strong>{album.title}</strong>
          <small>{album.primaryArtists || album.year || 'Album'}</small>
        </button>
      {/each}
    </div>
  </section>
{/if}

{#if results.playlists?.length}
  <section class="search-section">
    <h2 class="section-title">Playlists</h2>
    <div class="entity-row">
      {#each results.playlists as playlist (playlist.id)}
        <button class="entity-card" onclick={() => onNavigate('catalog-playlist', playlist.id)}>
          <img src={playlist.artwork} alt="" loading="lazy" />
          <strong>{playlist.title}</strong>
          <small>{playlist.songCount} tracks</small>
        </button>
      {/each}
    </div>
  </section>
{/if}

{#if !results.topQuery && !results.songs?.length && !results.artists?.length && !results.albums?.length && !results.playlists?.length}
  <div class="empty-state"><span>⌕</span><h2>No results found</h2><p>Try another song, artist, or album.</p></div>
{/if}

<style>
  .search-section { margin: 0 0 30px; }
  .section-title { margin: 0 0 13px; font-size: 16px; font-weight: 680; letter-spacing: -.3px; }
  .top-result {
    position: relative;
    display: flex; width: min(100%, 440px); align-items: center; gap: 16px; padding: 14px;
    border: 1px solid var(--border); border-radius: 14px; background: var(--surface); text-align: left;
  }
  .top-result-open { position: absolute; z-index: 1; inset: 0; background: transparent; cursor: pointer; }
  .top-result img, .top-placeholder { width: 76px; height: 76px; flex: 0 0 auto; border-radius: 10px; object-fit: cover; background: var(--surface-2); }
  .top-placeholder { display: grid; place-items: center; font-size: 30px; color: var(--accent); }
  .top-copy { display: flex; min-width: 0; flex: 1; flex-direction: column; gap: 6px; }
  .top-copy strong { overflow: hidden; color: var(--text); font-size: 16px; text-overflow: ellipsis; white-space: nowrap; }
  .top-copy small { color: var(--text-muted); text-transform: capitalize; }
  .top-play { position: relative; z-index: 2; display: grid; width: 38px; height: 38px; flex: 0 0 auto; place-items: center; border-radius: 50%; background: var(--accent); color: #fff; }
  span.top-play { pointer-events: none; }
  .entity-row { display: flex; gap: 16px; overflow-x: auto; padding: 2px 2px 9px; }
  .entity-card { display: flex; width: 142px; flex: 0 0 auto; flex-direction: column; gap: 6px; padding: 0; background: none; cursor: pointer; text-align: left; }
  .entity-card img, .artist-placeholder { width: 142px; height: 142px; border-radius: 10px; object-fit: cover; background: var(--surface-2); }
  .artist-card { align-items: center; text-align: center; }
  .artist-card img, .artist-placeholder { border-radius: 50%; }
  .artist-placeholder { display: grid; place-items: center; color: var(--accent); font-size: 40px; }
  .entity-card strong, .entity-card small { width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .entity-card strong { color: var(--text); font-size: 13px; font-weight: 600; }
  .entity-card small { color: var(--text-muted); font-size: 11px; }
  .inline-link { max-width: 150px; overflow: hidden; padding: 0; border: 0; background: transparent; color: inherit; cursor: pointer; text-overflow: ellipsis; white-space: nowrap; }
  .inline-link:hover { color: var(--text); text-decoration: underline; }
  .album-link { font-size: 12px; }
</style>
