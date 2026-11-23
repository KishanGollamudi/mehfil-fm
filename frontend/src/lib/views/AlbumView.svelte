<script>
  let { albumId, onNavigate, onPlay, onAlbum, onSaveTrack, notify } = $props();
  import * as api from '../api.js';
  import TrackActions from './TrackActions.svelte';

  let album = $state(null);
  let loading = $state(true);

  $effect(() => {
    loading = true;
    album = null;
    api.getAlbum(albumId)
      .then((data) => { album = data; })
      .catch((error) => notify(error.message))
      .finally(() => { loading = false; });
  });
</script>

{#if loading}
  <div class="detail-skeleton"><div></div><div></div></div>
{:else if album}
  <section class="collection-hero">
    {#if album.artwork}<img class="cover" src={album.artwork} alt={album.title} />{:else}<div class="cover-placeholder">♫</div>{/if}
    <div class="hero-copy">
      <p class="eyebrow">ALBUM</p>
      <h1>{album.title}</h1>
      {#if album.primaryArtistId}
        <button class="artist-link" onclick={() => onNavigate('artist', album.primaryArtistId)}>{album.primaryArtists}</button>
      {:else if album.primaryArtists}
        <p class="hero-subtitle">{album.primaryArtists}</p>
      {/if}
      <p class="hero-subtitle">{[album.year, `${album.songs?.length || album.songCount || 0} songs`].filter(Boolean).join(' · ')}</p>
      <button class="primary-button play-button" onclick={() => album.songs?.length && onPlay(album.songs, 0)} disabled={!album.songs?.length}>▶ Play All</button>
    </div>
  </section>

  {#if album.songs?.length}
    <div class="track-list">
      {#each album.songs as track, index (track.videoId)}
        <div class="track-row" role="button" tabindex="0" aria-label={`Play ${track.title}`} onclick={() => onPlay(album.songs, index)}
          onkeydown={(event) => {
            if (event.target === event.currentTarget && ['Enter', ' '].includes(event.key)) {
              event.preventDefault();
              onPlay(album.songs, index);
            }
          }}>
          <span class="track-art">{#if track.thumbnail}<img src={track.thumbnail} alt="" loading="lazy" />{:else}<span>♪</span>{/if}</span>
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
          <span class="track-duration">{Math.floor(track.duration / 60)}:{String(track.duration % 60).padStart(2, '0')}</span>
          <button class="row-action" aria-label={`Save ${track.title}`} onclick={(event) => { event.stopPropagation(); onSaveTrack(track, event); }}>＋</button>
          <TrackActions track={track} onAlbum={onAlbum} onArtist={(item) => onNavigate('artist', item.artistId)} />
        </div>
      {/each}
    </div>
  {/if}
{:else}
  <div class="empty-state"><span>♫</span><h2>Album not found</h2></div>
{/if}

<style>
  .collection-hero { display: flex; align-items: flex-end; gap: 26px; flex-wrap: wrap; margin-bottom: 30px; }
  .cover, .cover-placeholder { width: clamp(150px, 24vw, 230px); aspect-ratio: 1; border-radius: 14px; object-fit: cover; background: var(--surface-2); box-shadow: 0 16px 40px #0005; }
  .cover-placeholder { display: grid; place-items: center; color: var(--accent); font-size: 64px; }
  .hero-copy { min-width: 200px; flex: 1; }
  h1 { margin: 8px 0; font-size: clamp(28px, 5vw, 52px); font-weight: 760; letter-spacing: -1.5px; }
  .hero-subtitle, .artist-link { margin: 0 0 8px; color: var(--text-muted); font-size: 13px; }
  .artist-link { padding: 0; background: none; cursor: pointer; }
  .artist-link:hover { color: var(--text); text-decoration: underline; }
  .play-button { min-height: 42px; margin-top: 12px; padding: 0 22px; }
  .inline-link { padding: 0; background: transparent; color: inherit; cursor: pointer; }
  .inline-link:hover { text-decoration: underline; }
  .album-link { max-width: 140px; overflow: hidden; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
  .detail-skeleton { display: flex; gap: 24px; }
  .detail-skeleton div:first-child { width: 220px; aspect-ratio: 1; border-radius: 14px; background: #ffffff0a; }
  .detail-skeleton div:last-child { height: 100px; flex: 1; border-radius: 14px; background: #ffffff07; }
</style>
