<script>
  let { artistId, onNavigate, onPlay, onAlbum, onSaveTrack, notify } = $props();
  import * as api from '../api.js';
  import TrackActions from './TrackActions.svelte';

  let artist = $state(null);
  let loading = $state(true);

  $effect(() => {
    loading = true;
    artist = null;
    api.getArtist(artistId)
      .then((data) => { artist = data; })
      .catch((err) => notify(err.message))
      .finally(() => { loading = false; });
  });

  function playAll() {
    if (artist?.topSongs?.length) onPlay(artist.topSongs, 0);
  }
</script>

{#if loading}
  <div class="artist-skeleton">
    <div class="hero-skeleton"></div>
    {#each [1,2,3,4,5] as n (n)}
      <div class="row-skeleton"></div>
    {/each}
  </div>
{:else if artist}
  <div class="artist-hero">
    <div class="artist-avatar-wrap">
      {#if artist.image}
        <img src={artist.image} alt={artist.name} class="artist-avatar" />
      {:else}
        <div class="artist-avatar-placeholder">♪</div>
      {/if}
    </div>
    <div class="artist-meta">
      <p class="eyebrow">ARTIST</p>
      <h1 class="artist-name">{artist.name}</h1>
      {#if artist.followerCount > 0}
        <p class="artist-followers">{artist.followerCount.toLocaleString()} followers</p>
      {/if}
      {#if artist.bio}
        <p class="artist-bio">{artist.bio}</p>
      {/if}
      <button class="primary-button play-hero-btn" onclick={playAll} disabled={!artist.topSongs?.length}>
        ▶ Play All
      </button>
    </div>
  </div>

  {#if artist.topSongs?.length}
    <section class="artist-section">
      <h2 class="section-heading">Popular Tracks</h2>
      <div class="track-list">
        {#each artist.topSongs as track, i (track.videoId)}
          <div
            class="track-row"
            role="button"
            tabindex="0"
            aria-label={`Play ${track.title}`}
            onclick={() => onPlay(artist.topSongs, i)}
            onkeydown={(e) => {
              if (e.target === e.currentTarget && ['Enter', ' '].includes(e.key)) {
                e.preventDefault();
                onPlay(artist.topSongs, i);
              }
            }}
          >
            <span class="track-num">{i + 1}</span>
            <span class="track-art">
              {#if track.thumbnail}
                <img src={track.thumbnail} alt="" loading="lazy" />
              {:else}
                <span>♪</span>
              {/if}
            </span>
            <span class="track-copy">
              <span class="track-title">{track.title}</span>
              <span class="track-artist">
                {#if track.artistId}
                  <button class="track-artist-link" onclick={(e) => { e.stopPropagation(); onNavigate('artist', track.artistId); }}>{track.artist}</button>
                {:else}{track.artist}{/if}
              </span>
            </span>
            {#if track.albumId || track.album}
              <button class="link-btn" onclick={(e) => { e.stopPropagation(); onAlbum(track); }}>
                {track.album}
              </button>
            {/if}
            <button class="row-action" aria-label={`Save ${track.title}`} onclick={(e) => { e.stopPropagation(); onSaveTrack(track, e); }}>＋</button>
            <TrackActions track={track} onAlbum={onAlbum} onArtist={(item) => onNavigate('artist', item.artistId)} />
          </div>
        {/each}
      </div>
    </section>
  {/if}

  {#if artist.topAlbums?.length}
    <section class="artist-section">
      <h2 class="section-heading">Albums</h2>
      <div class="album-grid">
        {#each artist.topAlbums as album (album.id)}
          <button class="card card-square" onclick={() => onNavigate('album', album.id)}>
            <img src={album.artwork} alt={album.title} loading="lazy" class="card-img" />
            <span class="card-name">{album.title}</span>
            <span class="card-sub">{album.year || ''}</span>
          </button>
        {/each}
      </div>
    </section>
  {/if}

  {#if artist.singles?.length}
    <section class="artist-section">
      <h2 class="section-heading">Singles</h2>
      <div class="album-grid">
        {#each artist.singles as single (single.id)}
          <button class="card card-square" onclick={() => onNavigate('album', single.id)}>
            <img src={single.artwork} alt={single.title} loading="lazy" class="card-img" />
            <span class="card-name">{single.title}</span>
            <span class="card-sub">{single.year || ''}</span>
          </button>
        {/each}
      </div>
    </section>
  {/if}
{:else}
  <div class="empty-state"><span>♪</span><h2>Artist not found</h2></div>
{/if}

<style>
  .artist-skeleton { display: flex; flex-direction: column; gap: 12px; }
  .hero-skeleton { height: 220px; border-radius: 16px; background: #ffffff0a; }
  .row-skeleton { height: 56px; border-radius: 10px; background: #ffffff07; }

  .artist-hero {
    display: flex;
    gap: 28px;
    align-items: flex-end;
    margin-bottom: 32px;
    flex-wrap: wrap;
  }
  .artist-avatar-wrap { flex: 0 0 auto; }
  .artist-avatar, .artist-avatar-placeholder {
    width: 180px;
    height: 180px;
    border-radius: 50%;
    object-fit: cover;
    background: var(--surface-2);
    display: grid;
    place-items: center;
    font-size: 60px;
    color: var(--accent);
  }
  .artist-meta { flex: 1; min-width: 200px; }
  .artist-name { font-size: clamp(28px, 5vw, 52px); font-weight: 760; letter-spacing: -1.5px; margin: 6px 0 4px; }
  .artist-followers { color: var(--text-muted); font-size: 13px; margin: 0 0 8px; }
  .artist-bio { color: var(--text-muted); font-size: 13px; line-height: 1.6; max-width: 520px; margin: 0 0 16px; }
  .play-hero-btn { min-height: 44px; padding: 0 24px; font-size: 14px; }

  .artist-section { margin-bottom: 32px; }
  .section-heading { font-size: 15px; font-weight: 660; margin-bottom: 14px; }

  .track-num { width: 24px; text-align: right; color: var(--text-muted); font-size: 13px; flex: 0 0 auto; }
  .link-btn {
    background: transparent;
    border: none;
    color: var(--text-muted);
    font-size: 12px;
    cursor: pointer;
    padding: 0 8px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 140px;
  }
  .link-btn:hover { color: var(--text); text-decoration: underline; }
  .track-artist-link {
    max-width: 100%;
    overflow: hidden;
    padding: 0;
    background: transparent;
    color: inherit;
    cursor: pointer;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .track-artist-link:hover { color: var(--text); text-decoration: underline; }

  .album-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: 16px;
  }
  .card {
    display: flex; flex-direction: column; gap: 6px;
    background: transparent; border: none; cursor: pointer;
    text-align: left; padding: 0; border-radius: 10px;
    transition: transform 130ms ease;
  }
  .card:hover { transform: translateY(-3px); }
  .card-img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 10px; background: var(--surface-2); }
  .card-name { font-size: 13px; font-weight: 580; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .card-sub { font-size: 11px; color: var(--text-muted); }
</style>
