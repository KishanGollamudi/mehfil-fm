<script>
  import { player } from '../player.svelte.js';
  import * as api from '../api.js';

  let {
    open = false,
    showLyrics = $bindable(false),
    showQueue = $bindable(false),
    onSaveTrack = () => {},
  } = $props();
  let activeTab = $derived(showLyrics ? 'lyrics' : 'queue');
  let lyrics = $state('');
  let loadingLyrics = $state(false);
  let queue = $derived(player.queue);
  let currentIndex = $derived(player.currentIndex);

  async function fetchLyrics() {
    if (!player.currentTrack) return;
    loadingLyrics = true;
    try {
      const data = await api.getLyrics(player.currentTrack);
      lyrics = data.syncedLyrics || data.plainLyrics || 'No lyrics available';
    } catch (error) {
      lyrics = 'Failed to load lyrics';
    } finally {
      loadingLyrics = false;
    }
  }

  function playQueueTrack(index) {
    player.loadQueue(queue, index);
  }

  function removeFromQueue(index) {
    const newQueue = [...queue];
    newQueue.splice(index, 1);
    player.loadQueue(newQueue, Math.min(currentIndex, newQueue.length - 1));
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const minutes = Math.floor(seconds / 60);
    const remainder = Math.floor(seconds % 60).toString().padStart(2, '0');
    return `${minutes}:${remainder}`;
  }

  $effect(() => {
    if (open && activeTab === 'lyrics' && player.currentTrack) fetchLyrics();
  });

  $effect(() => {
    if (!player.currentTrack) {
      lyrics = '';
    }
  });
</script>

<aside class="right-panel" class:open={open} aria-label="Now Playing">
  <div class="panel-header">
    <h2 class="panel-title">Now Playing</h2>
    <div class="panel-tabs" role="tablist">
      <button
        class="tab-btn"
        class:active={activeTab === 'queue'}
        onclick={() => { showLyrics = false; showQueue = true; }}
        role="tab"
        aria-selected={activeTab === 'queue'}
      >
        Queue
        {#if queue.length}
          <span class="tab-count">{queue.length}</span>
        {/if}
      </button>
      <button
        class="tab-btn"
        class:active={activeTab === 'lyrics'}
        onclick={() => { showLyrics = true; showQueue = false; }}
        role="tab"
        aria-selected={activeTab === 'lyrics'}
      >
        Lyrics
      </button>
    </div>
  </div>

  {#if player.currentTrack}
    <div class="now-playing-content">
      <div class="now-playing-art">
        {#if player.currentTrack.thumbnail}
          <img src={player.currentTrack.thumbnail} alt={player.currentTrack.title} loading="lazy" />
        {:else}
          <div class="art-placeholder">♪</div>
        {/if}
      </div>
      <div class="now-playing-info">
        <h3 class="now-playing-title">{player.currentTrack.title}</h3>
        <p class="now-playing-artist">{player.currentTrack.artist}</p>
        <div class="now-playing-actions">
          <button class="icon-btn" aria-label="Add to favorites" onclick={() => { window.dispatchEvent(new CustomEvent('toggle-favorite', { detail: player.currentTrack })); }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 1 0 7.78L12 20.67 3.16 12.39a5.5 5.5 0 0 1 0-7.78 5.5 5.5 0 0 1 7.78 0L12 10.19l1.06-1.06a5.5 5.5 0 0 1 7.78 0z"></path></svg>
          </button>
          <button class="icon-btn" aria-label="Add to playlist" onclick={(event) => onSaveTrack(player.currentTrack, event)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>
          </button>
        </div>
      </div>
    </div>
  {:else}
    <div class="empty-state">
      <div class="empty-icon">♪</div>
      <p class="empty-text">Nothing playing</p>
      <p class="empty-subtext">Select a track to start your mehfil</p>
    </div>
  {/if}

  <div class="panel-content" role="tabpanel" aria-label={activeTab === 'queue' ? 'Playback queue' : 'Lyrics'}>
    {#if activeTab === 'queue'}
      {#if queue.length}
        <ul class="queue-list" role="list">
          {#each queue as track, index (track.videoId)}
            <li class="queue-item" class:playing={index === currentIndex} class:current={index === currentIndex}>
              <button class="queue-track" onclick={() => playQueueTrack(index)} aria-label={index === currentIndex ? 'Currently playing' : `Play ${track.title}`}>
                <div class="queue-art">
                  {#if track.thumbnail}
                    <img src={track.thumbnail} alt="" loading="lazy" />
                  {:else}
                    <div class="art-placeholder">♪</div>
                  {/if}
                  {#if index === currentIndex && player.isPlaying}
                    <span class="playing-indicator" aria-hidden="true">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                        <rect x="6" y="4" width="4" height="16"></rect>
                        <rect x="14" y="4" width="4" height="16"></rect>
                      </svg>
                    </span>
                  {/if}
                </div>
                <div class="queue-info">
                  <span class="queue-title">{track.title}</span>
                  <span class="queue-artist">{track.artist}</span>
                </div>
                <span class="queue-duration">{formatTime(track.duration)}</span>
              </button>
              <button class="queue-remove" aria-label={`Remove ${track.title} from queue`} onclick={(e) => { e.stopPropagation(); removeFromQueue(index); }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
              </button>
            </li>
          {/each}
        </ul>
      {:else}
        <div class="empty-state">
          <div class="empty-icon">♫</div>
          <p class="empty-text">Queue is empty</p>
          <p class="empty-subtext">Start playing music to build your queue</p>
        </div>
      {/if}
    {:else if activeTab === 'lyrics'}
      {#if loadingLyrics}
        <div class="lyrics-loading">Loading lyrics...</div>
      {:else if lyrics}
        <div class="lyrics-content">{lyrics}</div>
      {:else if player.currentTrack}
        <div class="empty-state">
          <div class="empty-icon">📝</div>
          <p class="empty-text">No lyrics available</p>
          <button class="retry-lyrics" onclick={fetchLyrics}>Retry</button>
        </div>
      {:else}
        <div class="empty-state">
          <div class="empty-icon">📝</div>
          <p class="empty-text">Select a track to view lyrics</p>
        </div>
      {/if}
    {/if}
  </div>

  <style>
    .right-panel {
      position: sticky;
      top: 0;
      height: 100vh;
      width: 300px;
      flex-shrink: 0;
      display: flex;
      flex-direction: column;
      background: var(--bg-panel);
      border-left: 1px solid rgba(255,255,255,0.08);
      overflow: hidden;
      transition: transform 0.3s cubic-bezier(0.4, 0, 0.2, 1);
      z-index: 10;
    }

    .right-panel.open {
      transform: translateX(0);
    }

    @media (max-width: 1024px) {
      .right-panel {
        position: fixed;
        right: 0;
        top: 0;
        bottom: 0;
        transform: translateX(100%);
        box-shadow: -4px 0 30px rgba(0,0,0,0.5);
      }
    }

    .panel-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 64px;
      padding: 0 20px;
      border-bottom: 1px solid rgba(255,255,255,0.06);
      flex-shrink: 0;
    }

    .panel-title {
      margin: 0;
      font-size: 16px;
      font-weight: 700;
      letter-spacing: -0.3px;
      color: var(--text);
    }

    .panel-tabs {
      display: flex;
      gap: 4px;
      background: rgba(255,255,255,0.04);
      border-radius: 8px;
      padding: 4px;
    }

    .tab-btn {
      display: flex;
      align-items: center;
      gap: 6px;
      min-height: 32px;
      padding: 0 12px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--text-muted);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s ease;
    }

    .tab-btn:hover {
      color: var(--text);
      background: rgba(255,255,255,0.06);
    }

    .tab-btn.active {
      background: var(--accent);
      color: #1a1408;
    }

    .tab-count {
      min-width: 18px;
      height: 18px;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 999px;
      background: rgba(255,255,255,0.15);
      font-size: 10px;
      font-weight: 700;
    }

    .tab-btn.active .tab-count {
      background: rgba(26, 20, 8, 0.3);
    }

    .now-playing-content {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 16px;
      padding: 24px 20px;
      text-align: center;
    }

    .now-playing-art {
      position: relative;
      width: 180px;
      height: 180px;
      border-radius: 18px;
      overflow: hidden;
      box-shadow: 0 20px 50px rgba(0,0,0,0.4);
    }

    .now-playing-art img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }

    .art-placeholder {
      width: 100%;
      height: 100%;
      display: grid;
      place-items: center;
      background: var(--bg-elevated);
      color: var(--accent);
      font-size: 48px;
    }

    .now-playing-info {
      display: flex;
      flex-direction: column;
      gap: 6px;
      width: 100%;
    }

    .now-playing-title {
      margin: 0;
      font-size: 18px;
      font-weight: 700;
      letter-spacing: -0.3px;
      color: var(--text);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .now-playing-artist {
      margin: 0;
      font-size: 14px;
      color: var(--text-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .now-playing-actions {
      display: flex;
      justify-content: center;
      gap: 10px;
      margin-top: 4px;
    }

    .icon-btn {
      display: grid;
      width: 36px;
      height: 36px;
      place-items: center;
      border: 1px solid rgba(255,255,255,0.08);
      border-radius: 10px;
      background: rgba(255,255,255,0.04);
      color: var(--text-muted);
      cursor: pointer;
      transition: all 0.2s ease;
    }

    .icon-btn:hover {
      border-color: rgba(255,255,255,0.15);
      background: rgba(255,255,255,0.08);
      color: var(--text);
      transform: translateY(-1px);
    }

    .panel-content {
      flex: 1;
      overflow-y: auto;
      padding: 0 16px 20px;
    }

    .queue-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .queue-item {
      display: flex;
      align-items: center;
      gap: 12px;
      border-radius: 10px;
      transition: background 0.2s ease;
    }

    .queue-item:hover {
      background: rgba(255,255,255,0.04);
    }

    .queue-item.playing {
      background: linear-gradient(90deg, color-mix(in srgb, var(--accent) 12%, transparent) 0%, transparent 100%);
    }

    .queue-track {
      display: flex;
      align-items: center;
      gap: 12px;
      width: 100%;
      padding: 8px 12px;
      border: none;
      border-radius: 10px;
      background: transparent;
      color: var(--text);
      cursor: pointer;
      text-align: left;
      transition: background 0.2s ease;
    }

    .queue-track:hover {
      background: rgba(255,255,255,0.05);
    }

    .queue-item.playing .queue-track {
      color: var(--text);
    }

    .queue-art {
      position: relative;
      width: 44px;
      height: 44px;
      flex-shrink: 0;
      border-radius: 8px;
      overflow: hidden;
    }

    .queue-art img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }

    .playing-indicator {
      position: absolute;
      inset: 0;
      display: grid;
      place-items: center;
      background: rgba(0,0,0,0.6);
      color: var(--accent);
    }

    .queue-info {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .queue-title {
      font-size: 13px;
      font-weight: 550;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .queue-artist {
      font-size: 11px;
      color: var(--text-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .queue-duration {
      font-size: 11px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      color: var(--text-muted);
      flex-shrink: 0;
    }

    .queue-remove {
      display: grid;
      width: 28px;
      height: 28px;
      place-items: center;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--text-muted);
      cursor: pointer;
      opacity: 0;
      transition: all 0.2s ease;
    }

    .queue-item:hover .queue-remove {
      opacity: 1;
    }

    .queue-remove:hover {
      background: rgba(224, 92, 103, 0.15);
      color: #e05c67;
    }

    .lyrics-content {
      padding: 16px 0;
      line-height: 1.8;
      color: var(--text);
      font-size: 14px;
      white-space: pre-wrap;
      word-wrap: break-word;
    }

    .lyrics-loading {
      display: flex;
      align-items: center;
      justify-content: center;
      height: 120px;
      color: var(--text-muted);
      font-size: 14px;
    }

    .empty-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 40px 20px;
      text-align: center;
      color: var(--text-muted);
    }

    .empty-icon {
      font-size: 40px;
      margin-bottom: 12px;
      opacity: 0.5;
    }

    .empty-text {
      margin: 0 0 6px;
      font-size: 15px;
      font-weight: 550;
      color: var(--text);
    }

    .empty-subtext {
      margin: 0;
      font-size: 13px;
      line-height: 1.5;
    }

    .retry-lyrics {
      margin-top: 16px;
      padding: 8px 16px;
      border: 1px solid var(--accent);
      border-radius: 8px;
      background: transparent;
      color: var(--accent);
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s ease;
    }

    .retry-lyrics:hover {
      background: var(--accent);
      color: #1a1408;
    }

    /* Scrollbar */
    .panel-content::-webkit-scrollbar {
      width: 6px;
    }
    .panel-content::-webkit-scrollbar-track {
      background: transparent;
    }
    .panel-content::-webkit-scrollbar-thumb {
      background: rgba(255,255,255,0.1);
      border-radius: 3px;
    }
    .panel-content::-webkit-scrollbar-thumb:hover {
      background: rgba(255,255,255,0.2);
    }
  </style>
</aside>