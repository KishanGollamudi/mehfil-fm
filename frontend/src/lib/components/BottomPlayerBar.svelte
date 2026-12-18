<script>
  import { player } from '../player.svelte.js';
  import { extractColorsFromImage, applyColors, resetColors } from '../colors.js';

  let {
    showLyrics = $bindable(false),
    showQueue = $bindable(false),
    showEQ = $bindable(false),
    onNavigate = () => {},
  } = $props();
  let hovered = $state(false);
  let volumeBeforeMute = 0.8;

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const minutes = Math.floor(seconds / 60);
    const remainder = Math.floor(seconds % 60).toString().padStart(2, '0');
    return `${minutes}:${remainder}`;
  }

  function toggleMute() {
    if (player.volume > 0) {
      volumeBeforeMute = player.volume;
      player.setVolume(0);
    } else {
      player.setVolume(volumeBeforeMute || 0.8);
    }
  }

  $effect(() => {
    const thumbnail = player.currentTrack?.thumbnail;
    let active = true;
    if (!thumbnail) {
      resetColors();
      return;
    }
    extractColorsFromImage(thumbnail)
      .then((colors) => { if (active) applyColors(colors); })
      .catch((error) => console.warn('Unable to apply artwork colors', error));
    return () => { active = false; };
  });
</script>

<footer class="player-bar" class:hovered={hovered} onmouseenter={() => hovered = true} onmouseleave={() => hovered = false} aria-label="Audio player">
  <!-- Left: Track Info -->
  <div class="player-left">
    <div class="track-art" aria-hidden="true">
      {#if player.currentTrack?.thumbnail}
        <img src={player.currentTrack.thumbnail} alt="" loading="lazy" />
      {:else}
        <div class="art-placeholder">♪</div>
      {/if}
    </div>
    <div class="track-info" class:playing={player.isPlaying}>
      {#if player.currentTrack}
        <button class="track-title" onclick={() => { showQueue = true; showLyrics = false; }}>
          {player.currentTrack.title}
        </button>
        <button class="track-artist" onclick={() => { if (player.currentTrack?.artistId) onNavigate('artist', player.currentTrack.artistId); }}>
          {player.currentTrack.artist}
        </button>
      {:else}
        <span class="track-title">Choose a track to begin</span>
        <span class="track-artist">Your mehfil is waiting</span>
      {/if}
    </div>
    <button class="favorite-btn" aria-label="Add to favorites" aria-pressed={false} onclick={() => { if (player.currentTrack) window.dispatchEvent(new CustomEvent('toggle-favorite', { detail: player.currentTrack })); }}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 1 0 7.78L12 20.67 3.16 12.39a5.5 5.5 0 0 1 0-7.78 5.5 5.5 0 0 1 7.78 0L12 10.19l1.06-1.06a5.5 5.5 0 0 1 7.78 0z"></path></svg>
    </button>
  </div>

  <!-- Center: Transport Controls -->
  <div class="player-center">
    <div class="transport-controls">
      <button class="control-btn shuffle-btn" aria-label="Shuffle" onclick={() => player.toggleShuffle()}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 3 21 3 21 8"></polyline><path d="M4 20h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2z"></path><polyline points="8 21 3 21 3 16"></polyline></svg>
      </button>
      <button class="control-btn prev-btn" aria-label="Previous track" onclick={() => player.prev()}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M19 7v10H6.5l9-5-9-5H19z"/><path d="M5 7v10h4V7H5z"/></svg>
      </button>
      <button class="play-pause-btn" aria-label={player.isPlaying ? 'Pause' : 'Play'} onclick={() => player.togglePlay()}>
        {#if player.isPlaying}
          <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>
        {:else}
          <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
        {/if}
      </button>
      <button class="control-btn next-btn" aria-label="Next track" onclick={() => player.next()}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M5 7v10h4V7H5zm14 0v10h4.5l-9-5 9-5H19z"/></svg>
      </button>
      <button class="control-btn repeat-btn" aria-label="Repeat" onclick={() => player.toggleRepeat()}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"></polyline><path d="M3 11V9a4 4 0 0 1 4-4h14"></path><polyline points="7 23 3 19 7 15"></polyline><path d="M21 13v2a4 4 0 0 1-4 4H3"></path></svg>
      </button>
    </div>
    <div class="progress-section">
      <span class="time-current">{formatTime(player.currentTime)}</span>
      <div class="progress-bar" role="slider" aria-label="Playback progress" aria-valuemin="0" aria-valuemax={player.effectiveDuration || 1} aria-valuenow={player.currentTime} tabindex="0" 
        onkeydown={(e) => {
          const step = (player.effectiveDuration || 1) / 100;
          if (e.key === 'ArrowRight') { e.preventDefault(); player.seek(Math.min(player.effectiveDuration, player.currentTime + step * 5)); }
          else if (e.key === 'ArrowLeft') { e.preventDefault(); player.seek(Math.max(0, player.currentTime - step * 5)); }
        }}
        onclick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const percent = (e.clientX - rect.left) / rect.width;
          player.seek(percent * (player.effectiveDuration || 0));
        }}
      >
        <div class="progress-fill" style:width={`${Math.min(100, (player.currentTime / (player.effectiveDuration || 1)) * 100)}%`}></div>
        <div class="progress-handle" style:left={`${Math.min(100, (player.currentTime / (player.effectiveDuration || 1)) * 100)}%`} aria-hidden="true"></div>
      </div>
      <span class="time-total">{formatTime(player.effectiveDuration)}</span>
    </div>
  </div>

  <!-- Right: Options & Volume -->
  <div class="player-right">
    <div class="player-options">
      <button class="option-btn" class:active={showEQ} aria-label="Equalizer" aria-pressed={showEQ} onclick={() => showEQ = !showEQ}>≋</button>
      <button class="option-btn" class:active={showLyrics} aria-label="Lyrics" aria-pressed={showLyrics} onclick={() => { showLyrics = !showLyrics; if (showLyrics) showQueue = false; }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path></svg>
      </button>
      <button class="option-btn" class:active={showQueue} aria-label="Queue" aria-pressed={showQueue} onclick={() => { showQueue = !showQueue; if (showQueue) showLyrics = false; }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line><line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line><line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line><line x1="1" y1="14" x2="7" y2="14"></line></svg>
      </button>
      <div class="volume-control">
        <button class="volume-btn" aria-label={player.volume === 0 ? 'Unmute' : 'Mute'} onclick={toggleMute}>
          {#if player.volume === 0}
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line></svg>
          {:else if player.volume < 0.5}
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>
          {:else}
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M22 12a10 10 0 0 1-3.9 7.6"></path></svg>
          {/if}
        </button>
        <input 
          type="range" 
          class="volume-slider" 
          min="0" 
          max="1" 
          step="0.01" 
          value={player.volume} 
          aria-label="Volume"
          oninput={(e) => player.setVolume(Number(e.currentTarget.value))}
        />
      </div>
    </div>
  </div>

  <style>
    .player-bar {
      position: fixed;
      z-index: 100;
      left: 0;
      right: 0;
      bottom: 0;
      display: grid;
      grid-template-columns: minmax(0, 1.2fr) minmax(400px, 1.5fr) minmax(0, 1fr);
      align-items: center;
      gap: 24px;
      height: 90px;
      padding: 0 24px;
      background: linear-gradient(180deg, rgba(29, 21, 11, 0) 0%, var(--bg-base) 30%, var(--bg-base) 100%);
      backdrop-filter: blur(24px) saturate(140%);
      -webkit-backdrop-filter: blur(24px) saturate(140%);
      border-top: 1px solid rgba(255,255,255,0.06);
      box-shadow: 0 -4px 30px rgba(0,0,0,0.3);
      transition: background 0.6s ease, border-color 0.6s ease;
    }

    .player-bar:hovered {
      background: var(--bg-elevated);
      border-top-color: rgba(255,255,255,0.1);
    }

    /* Left Section */
    .player-left {
      display: flex;
      align-items: center;
      gap: 14px;
      min-width: 0;
    }

    .track-art {
      position: relative;
      width: 56px;
      height: 56px;
      flex-shrink: 0;
      border-radius: 12px;
      overflow: hidden;
      box-shadow: 0 8px 24px rgba(0,0,0,0.4);
    }

    .track-art img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      transition: transform 0.3s ease;
    }

    .player-bar:hovered .track-art img {
      transform: scale(1.05);
    }

    .art-placeholder {
      width: 100%;
      height: 100%;
      display: grid;
      place-items: center;
      background: var(--bg-elevated);
      color: var(--accent);
      font-size: 24px;
    }

    .track-info {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }

    .track-title,
    .track-artist {
      display: block;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      background: none;
      border: none;
      padding: 0;
      cursor: pointer;
      text-align: left;
      transition: color 0.2s ease;
    }

    .track-title {
      font-size: 14px;
      font-weight: 600;
      color: var(--text);
    }

    .track-title:hover {
      color: var(--accent);
      text-decoration: underline;
    }

    .track-artist {
      font-size: 12px;
      color: var(--text-muted);
    }

    .track-artist:hover {
      color: var(--text);
      text-decoration: underline;
    }

    .favorite-btn {
      display: grid;
      width: 36px;
      height: 36px;
      place-items: center;
      border: 1px solid rgba(255,255,255,0.08);
      border-radius: 10px;
      background: rgba(255,255,255,0.04);
      color: var(--text-muted);
      cursor: pointer;
      flex-shrink: 0;
      transition: all 0.2s ease;
    }

    .favorite-btn:hover {
      border-color: rgba(224, 92, 103, 0.4);
      background: rgba(224, 92, 103, 0.1);
      color: #e05c67;
      transform: scale(1.1);
    }

    .favorite-btn:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }

    /* Center Section */
    .player-center {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }

    .transport-controls {
      display: flex;
      align-items: center;
      gap: 16px;
    }

    .control-btn {
      display: grid;
      width: 36px;
      height: 36px;
      place-items: center;
      border: none;
      border-radius: 50%;
      background: transparent;
      color: var(--text-muted);
      cursor: pointer;
      transition: all 0.2s ease;
    }

    .control-btn:hover {
      background: rgba(255,255,255,0.08);
      color: var(--text);
      transform: scale(1.1);
    }

    .control-btn:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }

    .control-btn.active {
      color: var(--accent);
    }

    .play-pause-btn {
      display: grid;
      width: 48px;
      height: 48px;
      place-items: center;
      border: none;
      border-radius: 50%;
      background: var(--accent);
      color: #1a1408;
      cursor: pointer;
      box-shadow: 0 8px 30px color-mix(in srgb, var(--accent) 40%, transparent);
      transition: all 0.2s ease;
    }

    .play-pause-btn:hover {
      transform: scale(1.06);
      box-shadow: 0 12px 40px color-mix(in srgb, var(--accent) 50%, transparent);
    }

    .play-pause-btn:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 3px;
    }

    .play-pause-btn svg {
      width: 24px;
      height: 24px;
    }

    .progress-section {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      max-width: 500px;
    }

    .time-current,
    .time-total {
      font-size: 11px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      color: var(--text-muted);
      min-width: 40px;
    }

    .time-total {
      text-align: right;
    }

    .progress-bar {
      position: relative;
      flex: 1;
      height: 4px;
      border-radius: 999px;
      background: rgba(255,255,255,0.12);
      cursor: pointer;
      overflow: visible;
    }

    .progress-bar:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 3px;
      border-radius: 999px;
    }

    .progress-fill {
      height: 100%;
      border-radius: 999px;
      background: var(--accent);
      transition: width 0.1s linear;
      box-shadow: 0 0 8px var(--accent);
    }

    .progress-handle {
      position: absolute;
      top: 50%;
      transform: translate(-50%, -50%);
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: var(--accent);
      box-shadow: 0 0 0 3px var(--bg-base), 0 2px 8px rgba(0,0,0,0.4);
      opacity: 0;
      transition: opacity 0.2s ease, transform 0.1s ease;
      pointer-events: none;
    }

    .player-bar:hovered .progress-handle,
    .progress-bar:focus-within .progress-handle,
    .progress-bar:hover .progress-handle {
      opacity: 1;
    }

    /* Right Section */
    .player-right {
      display: flex;
      justify-content: flex-end;
      align-items: center;
      min-width: 0;
    }

    .player-options {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .option-btn {
      display: grid;
      width: 40px;
      height: 40px;
      place-items: center;
      border: 1px solid rgba(255,255,255,0.08);
      border-radius: 10px;
      background: rgba(255,255,255,0.04);
      color: var(--text-muted);
      cursor: pointer;
      transition: all 0.2s ease;
    }

    .option-btn:hover {
      border-color: rgba(255,255,255,0.15);
      background: rgba(255,255,255,0.08);
      color: var(--text);
      transform: translateY(-1px);
    }

    .option-btn.active {
      border-color: var(--accent);
      background: color-mix(in srgb, var(--accent) 15%, transparent);
      color: var(--accent);
    }

    .option-btn:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }

    .volume-control {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .volume-btn {
      display: grid;
      width: 36px;
      height: 36px;
      place-items: center;
      border: none;
      border-radius: 50%;
      background: transparent;
      color: var(--text-muted);
      cursor: pointer;
      transition: all 0.2s ease;
    }

    .volume-btn:hover {
      background: rgba(255,255,255,0.08);
      color: var(--text);
    }

    .volume-slider {
      width: 100px;
      height: 4px;
      border-radius: 999px;
      background: rgba(255,255,255,0.12);
      appearance: none;
      cursor: pointer;
      transition: width 0.2s ease;
    }

    .volume-slider::-webkit-slider-thumb {
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: var(--accent);
      appearance: none;
      box-shadow: 0 0 0 3px var(--bg-base), 0 2px 6px rgba(0,0,0,0.4);
      opacity: 0;
      transition: opacity 0.2s ease;
    }

    .volume-control:hover .volume-slider::-webkit-slider-thumb,
    .volume-slider:focus::-webkit-slider-thumb {
      opacity: 1;
    }

    .volume-slider::-moz-range-thumb {
      width: 12px;
      height: 12px;
      border: none;
      border-radius: 50%;
      background: var(--accent);
      box-shadow: 0 0 0 3px var(--bg-base), 0 2px 6px rgba(0,0,0,0.4);
    }

    /* Mobile adjustments */
    @media (max-width: 768px) {
      .player-bar {
        grid-template-columns: 1fr;
        grid-template-rows: auto auto;
        height: auto;
        padding: 12px 16px;
        gap: 8px;
      }

      .player-left {
        order: 1;
      }

      .player-center {
        order: 2;
        width: 100%;
      }

      .player-right {
        order: 3;
        justify-content: center;
        width: 100%;
      }

      .track-art {
        width: 48px;
        height: 48px;
      }

      .track-title {
        font-size: 13px;
      }

      .track-artist {
        font-size: 11px;
      }

      .favorite-btn {
        width: 32px;
        height: 32px;
      }

      .transport-controls {
        gap: 12px;
      }

      .control-btn {
        width: 32px;
        height: 32px;
      }

      .play-pause-btn {
        width: 44px;
        height: 44px;
      }

      .progress-section {
        max-width: 100%;
      }

      .volume-slider {
        width: 80px;
      }
    }

    @media (max-width: 480px) {
      .track-artist,
      .option-btn:not(.volume-btn) {
        display: none;
      }

      .volume-slider {
        width: 60px;
      }
    }
  </style>
</footer>