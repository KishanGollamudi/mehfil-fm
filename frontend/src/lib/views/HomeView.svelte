<script>
  let { onNavigate, onPlay, notify } = $props();
  import * as api from '../api.js';

  let feed = $state(null);
  let loading = $state(true);

  $effect(() => {
    api.getHome()
      .then((data) => { feed = data; })
      .catch((err) => notify(err.message))
      .finally(() => { loading = false; });
  });

  async function playAlbum(id) {
    try {
      const album = await api.getAlbum(id);
      if (album.songs?.length) onPlay(album.songs, 0);
      else notify('No tracks are available for this album.');
    } catch (error) {
      notify(error.message);
    }
  }

  async function playPlaylist(id) {
    try {
      const playlist = await api.getCatalogPlaylist(id);
      if (playlist.songs?.length) onPlay(playlist.songs, 0);
      else notify('No tracks are available for this playlist.');
    } catch (error) {
      notify(error.message);
    }
  }
</script>

{#if loading}
  <div class="home-loading">
    {#each [1,2,3,4,5,6] as n (n)}
      <div class="card-skeleton"></div>
    {/each}
  </div>
{:else if feed}
  {#if feed.newReleases?.length}
    <section class="shelf">
      <h2 class="shelf-title">New Releases</h2>
      <div class="shelf-row">
        {#each feed.newReleases as album (album.id)}
          <article class="card card-square">
            <img src={album.artwork} alt={album.title} loading="lazy" class="card-img" />
            <span class="card-name">{album.title}</span>
            <span class="card-sub">{album.primaryArtists}</span>
          <button class="card-nav" aria-label={`Open album ${album.title}`} onclick={() => onNavigate('album', album.id)}></button>
          <button class="card-play" aria-label={`Play album ${album.title}`} onclick={(event) => { event.stopPropagation(); void playAlbum(album.id); }}>▶</button>
          </article>
        {/each}
      </div>
    </section>
  {/if}

  {#if feed.trendingAlbums?.length}
    <section class="shelf">
      <h2 class="shelf-title">Trending Albums</h2>
      <div class="shelf-row">
        {#each feed.trendingAlbums as album (album.id)}
          <article class="card card-square">
            <img src={album.artwork} alt={album.title} loading="lazy" class="card-img" />
            <span class="card-name">{album.title}</span>
            <span class="card-sub">{album.primaryArtists}</span>
          <button class="card-nav" aria-label={`Open album ${album.title}`} onclick={() => onNavigate('album', album.id)}></button>
          <button class="card-play" aria-label={`Play album ${album.title}`} onclick={(event) => { event.stopPropagation(); void playAlbum(album.id); }}>▶</button>
          </article>
        {/each}
      </div>
    </section>
  {/if}

  {#if feed.topCharts?.length}
    <section class="shelf">
      <h2 class="shelf-title">Top Charts</h2>
      <div class="shelf-row">
        {#each feed.topCharts as pl (pl.id)}
          <article class="card card-square">
            <img src={pl.artwork} alt={pl.title} loading="lazy" class="card-img" />
            <span class="card-name">{pl.title}</span>
            <span class="card-sub">{pl.songCount} tracks</span>
          <button class="card-nav" aria-label={`Open chart ${pl.title}`} onclick={() => onNavigate('catalog-playlist', pl.id)}></button>
          <button class="card-play" aria-label={`Play chart ${pl.title}`} onclick={(event) => { event.stopPropagation(); void playPlaylist(pl.id); }}>▶</button>
          </article>
        {/each}
      </div>
    </section>
  {/if}

  {#if feed.curatedPlaylists?.length}
    <section class="shelf">
      <h2 class="shelf-title">Curated Playlists</h2>
      <div class="shelf-row">
        {#each feed.curatedPlaylists as pl (pl.id)}
          <article class="card card-square">
            <img src={pl.artwork} alt={pl.title} loading="lazy" class="card-img" />
            <span class="card-name">{pl.title}</span>
            <span class="card-sub">{pl.songCount} tracks</span>
          <button class="card-nav" aria-label={`Open playlist ${pl.title}`} onclick={() => onNavigate('catalog-playlist', pl.id)}></button>
          <button class="card-play" aria-label={`Play playlist ${pl.title}`} onclick={(event) => { event.stopPropagation(); void playPlaylist(pl.id); }}>▶</button>
          </article>
        {/each}
      </div>
    </section>
  {/if}

  {#if !feed.newReleases?.length && !feed.trendingAlbums?.length && !feed.topCharts?.length && !feed.curatedPlaylists?.length}
    <div class="empty-state">
      <span>♫</span>
      <h2>Nothing to show right now</h2>
      <p>Try searching for a song or artist.</p>
    </div>
  {/if}
{/if}

<style>
  .home-loading {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: 16px;
    padding: 8px 0;
  }
  .card-skeleton {
    height: 180px;
    border-radius: 12px;
    background: linear-gradient(100deg, #ffffff09 20%, #ffffff14 45%, #ffffff09 70%);
    background-size: 220% 100%;
    animation: shimmer 1.3s ease-in-out infinite;
  }
  @keyframes shimmer { to { background-position: -220% 0; } }

  .shelf { margin-bottom: 36px; }
  .shelf-title {
    font-size: 16px;
    font-weight: 680;
    letter-spacing: -0.3px;
    margin-bottom: 14px;
    color: var(--text);
  }
  .shelf-row {
    display: flex;
    gap: 14px;
    overflow-x: auto;
    padding-bottom: 8px;
    scrollbar-width: thin;
  }
  .card {
    position: relative;
    flex: 0 0 auto;
    width: 148px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    background: transparent;
    border: none;
    cursor: pointer;
    text-align: left;
    padding: 0;
    border-radius: 10px;
    transition: transform 130ms ease;
  }
  .card:hover { transform: translateY(-3px); }
  .card-nav { position: absolute; z-index: 1; inset: 0; background: transparent; cursor: pointer; }
  .card-play {
    position: absolute;
    z-index: 2;
    top: 10px;
    right: 10px;
    display: grid;
    width: 38px;
    height: 38px;
    place-items: center;
    border-radius: 50%;
    background: var(--accent);
    color: #fff;
    cursor: pointer;
    opacity: 0;
    transform: translateY(4px);
    transition: opacity 130ms ease, transform 130ms ease;
  }
  .card:hover .card-play, .card:focus-within .card-play { opacity: 1; transform: translateY(0); }
  .card-img {
    width: 148px;
    height: 148px;
    object-fit: cover;
    border-radius: 10px;
    background: var(--surface-2);
  }
  .card-name {
    font-size: 13px;
    font-weight: 580;
    color: var(--text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 148px;
  }
  .card-sub {
    font-size: 11px;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 148px;
  }
</style>
