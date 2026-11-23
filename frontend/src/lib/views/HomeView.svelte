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
          <button class="card card-square" onclick={() => onNavigate('album', album.id)}>
            <img src={album.artwork} alt={album.title} loading="lazy" class="card-img" />
            <span class="card-name">{album.title}</span>
            <span class="card-sub">{album.primaryArtists}</span>
          </button>
        {/each}
      </div>
    </section>
  {/if}

  {#if feed.trendingAlbums?.length}
    <section class="shelf">
      <h2 class="shelf-title">Trending Albums</h2>
      <div class="shelf-row">
        {#each feed.trendingAlbums as album (album.id)}
          <button class="card card-square" onclick={() => onNavigate('album', album.id)}>
            <img src={album.artwork} alt={album.title} loading="lazy" class="card-img" />
            <span class="card-name">{album.title}</span>
            <span class="card-sub">{album.primaryArtists}</span>
          </button>
        {/each}
      </div>
    </section>
  {/if}

  {#if feed.topCharts?.length}
    <section class="shelf">
      <h2 class="shelf-title">Top Charts</h2>
      <div class="shelf-row">
        {#each feed.topCharts as pl (pl.id)}
          <button class="card card-square" onclick={() => onNavigate('catalog-playlist', pl.id)}>
            <img src={pl.artwork} alt={pl.title} loading="lazy" class="card-img" />
            <span class="card-name">{pl.title}</span>
            <span class="card-sub">{pl.songCount} tracks</span>
          </button>
        {/each}
      </div>
    </section>
  {/if}

  {#if feed.curatedPlaylists?.length}
    <section class="shelf">
      <h2 class="shelf-title">Curated Playlists</h2>
      <div class="shelf-row">
        {#each feed.curatedPlaylists as pl (pl.id)}
          <button class="card card-square" onclick={() => onNavigate('catalog-playlist', pl.id)}>
            <img src={pl.artwork} alt={pl.title} loading="lazy" class="card-img" />
            <span class="card-name">{pl.title}</span>
            <span class="card-sub">{pl.songCount} tracks</span>
          </button>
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
