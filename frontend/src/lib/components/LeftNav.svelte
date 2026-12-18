<script>
  import * as api from '../api.js';

  let {
    activeView,
    activeTheme,
    themes,
    currentTrack,
    open = false,
    collapsed = $bindable(false),
    onNavigate = () => {},
    onSelectTheme = () => {},
    onPlay = () => {},
    onLogout = () => {},
  } = $props();
  
  const moodChips = [
    { id: 'shaadi', label: 'Shaadi', icon: '💍' },
    { id: 'devotional', label: 'Devotional', icon: '🕉️' },
    { id: 'dandia', label: 'Dandia', icon: '🎭' },
    { id: 'bhojpuri', label: 'Bhojpuri', icon: '🎵' },
    { id: 'corporate-majdoor', label: 'Corporate Majdoor', icon: '💼' },
    { id: 'anime-kitchen', label: 'Anime Kitchen', icon: '🍜' },
    { id: 'highway-night', label: 'Highway Night', icon: '🛣️' },
    { id: 'monsoon', label: 'Monsoon', icon: '🌧️' },
  ];

  async function startMoodRadio(moodId) {
    if (!currentTrack?.videoId) {
      onNavigate('search');
      return;
    }
    try {
      const data = await api.getRadio(currentTrack.videoId, { mood: moodId });
      if (data.tracks?.length) {
        onPlay(data.tracks, 0);
      }
    } catch (error) {
      console.error('Failed to start mood radio:', error);
    }
  }

  function isActiveTheme(themeId) {
    return activeTheme?.id === themeId;
  }

  function isActiveView(view) {
    return activeView === view && !activeTheme;
  }
</script>

<aside class="left-nav" class:collapsed={collapsed} class:open={open} aria-label="Main navigation">
  <div class="nav-header">
    <a class="wordmark" href="/" onclick={(e) => { e.preventDefault(); onNavigate('home'); }}>
      <span class="wordmark-icon">♪</span>
      <span class="wordmark-text">mehfil.</span>
    </a>
    <button class="collapse-toggle" aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'} onclick={() => collapsed = !collapsed} aria-expanded={!collapsed}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        {#if collapsed}
          <polyline points="9 18 15 12 9 6"></polyline>
        {:else}
          <polyline points="15 18 9 12 15 6"></polyline>
        {/if}
      </svg>
    </button>
  </div>

  <nav class="nav-sections">
    <!-- Group 1: Discover -->
    <div class="nav-group">
      <span class="nav-group-label">Discover</span>
      <button class="nav-item" class:active={isActiveView('home')} onclick={() => onNavigate('home')}>
        <span class="nav-icon" aria-hidden="true">⌂</span>
        <span class="nav-label">Home</span>
      </button>
      <button class="nav-item" class:active={activeView === 'radio'} onclick={() => { onNavigate('radio'); }}>
        <span class="nav-icon" aria-hidden="true">📻</span>
        <span class="nav-label">Radio</span>
      </button>
      <button class="nav-item" class:active={activeView === 'new-releases'} onclick={() => { onNavigate('new-releases'); }}>
        <span class="nav-icon" aria-hidden="true">✨</span>
        <span class="nav-label">New Releases</span>
      </button>
      <button class="nav-item" class:active={activeView === 'search'} onclick={() => { onNavigate('search'); }}>
        <span class="nav-icon" aria-hidden="true">⌕</span>
        <span class="nav-label">Search</span>
      </button>
    </div>

    <!-- Group 2: Your Mood -->
    <div class="nav-group">
      <span class="nav-group-label">Your Mood</span>
      <div class="mood-chips">
        {#each moodChips as chip (chip.id)}
          <button
            class="mood-chip"
            onclick={() => startMoodRadio(chip.id)}
            aria-label={`Play ${chip.label} radio`}
          >
            <span class="mood-chip-icon" aria-hidden="true">{chip.icon}</span>
            <span class="mood-chip-label">{chip.label}</span>
          </button>
        {/each}
      </div>
    </div>

    <!-- Group 3: My Music -->
    <div class="nav-group">
      <span class="nav-group-label">My Music</span>
      <button class="nav-item" class:active={activeView === 'favorites'} onclick={() => { onNavigate('favorites'); }}>
        <span class="nav-icon" aria-hidden="true">❤️</span>
        <span class="nav-label">Favorites</span>
      </button>
      <button class="nav-item" class:active={activeView === 'playlists'} onclick={() => { onNavigate('playlists'); }}>
        <span class="nav-icon" aria-hidden="true">♫</span>
        <span class="nav-label">Playlists</span>
      </button>
      <button class="nav-item" class:active={activeView === 'albums'} onclick={() => { onNavigate('albums'); }}>
        <span class="nav-icon" aria-hidden="true">💿</span>
        <span class="nav-label">Albums</span>
      </button>
      <button class="nav-item" class:active={activeView === 'artists'} onclick={() => { onNavigate('artists'); }}>
        <span class="nav-icon" aria-hidden="true">🎤</span>
        <span class="nav-label">Artists</span>
      </button>
    </div>

    <!-- Mood Themes from API -->
    {#if themes.length}
      <div class="nav-group">
        <span class="nav-group-label">Moods</span>
        {#each themes as theme (theme.id)}
          <button
            class="nav-item theme-item"
            class:active={isActiveTheme(theme.id)}
            style:--theme-accent={theme.accent}
            onclick={() => onSelectTheme(theme)}
          >
            <span class="nav-icon" aria-hidden="true">{theme.icon}</span>
            <span class="nav-label">{theme.name}</span>
            {#if theme.searchable}
              <span class="search-badge" aria-hidden="true">⌕</span>
            {/if}
          </button>
        {/each}
      </div>
    {/if}
  </nav>

  <div class="nav-footer">
    <button class="nav-item" onclick={() => { onNavigate('settings'); }}>
      <span class="nav-icon" aria-hidden="true">⚙️</span>
      <span class="nav-label">Settings</span>
    </button>
    <button class="nav-item danger" onclick={onLogout}>
      <span class="nav-icon" aria-hidden="true">↗</span>
      <span class="nav-label">Logout</span>
    </button>
  </div>

  <style>
    .left-nav {
      position: sticky;
      top: 0;
      height: 100vh;
      width: 220px;
      flex-shrink: 0;
      display: flex;
      flex-direction: column;
      background: var(--bg-panel);
      border-right: 1px solid rgba(255,255,255,0.08);
      overflow-y: auto;
      transition: width 0.3s cubic-bezier(0.4, 0, 0.2, 1);
      z-index: 10;
    }
    
    .left-nav.collapsed {
      width: 64px;
    }

    .nav-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      height: 64px;
      padding: 0 16px;
      border-bottom: 1px solid rgba(255,255,255,0.06);
    }

    .wordmark {
      display: flex;
      align-items: center;
      gap: 10px;
      text-decoration: none;
      color: var(--text);
      font-weight: 700;
      font-size: 18px;
      letter-spacing: -0.5px;
      white-space: nowrap;
      overflow: hidden;
    }

    .wordmark-icon {
      display: grid;
      width: 32px;
      height: 32px;
      place-items: center;
      border-radius: 10px;
      background: linear-gradient(135deg, var(--accent), var(--accent-soft));
      color: #1a1408;
      font-size: 16px;
      flex-shrink: 0;
    }

    .left-nav.collapsed .wordmark-text {
      display: none;
    }

    .collapse-toggle {
      display: grid;
      width: 32px;
      height: 32px;
      place-items: center;
      border-radius: 8px;
      background: transparent;
      color: var(--text-muted);
      cursor: pointer;
      border: none;
      transition: background 0.2s ease, color 0.2s ease;
    }

    .collapse-toggle:hover {
      background: rgba(255,255,255,0.06);
      color: var(--text);
    }

    .nav-sections {
      flex: 1;
      padding: 16px 12px;
      overflow-y: auto;
    }

    .nav-group {
      margin-bottom: 24px;
    }

    .nav-group:last-child {
      margin-bottom: 0;
    }

    .nav-group-label {
      display: block;
      margin: 0 12px 10px;
      color: var(--text-muted);
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 1.5px;
      text-transform: uppercase;
      opacity: 1;
      transition: opacity 0.2s ease;
    }

    .left-nav.collapsed .nav-group-label {
      opacity: 0;
      pointer-events: none;
      height: 0;
      margin: 0;
      overflow: hidden;
    }

    .nav-item {
      display: flex;
      align-items: center;
      gap: 12px;
      width: 100%;
      min-height: 44px;
      padding: 0 12px;
      border: none;
      border-radius: 12px;
      background: transparent;
      color: var(--text-muted);
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      text-align: left;
      transition: background 0.2s ease, color 0.2s ease, transform 0.15s ease;
      white-space: nowrap;
    }

    .nav-item:hover {
      background: rgba(255,255,255,0.06);
      color: var(--text);
      transform: translateX(2px);
    }

    .nav-item.active {
      background: linear-gradient(90deg, color-mix(in srgb, var(--accent) 18%, transparent) 0%, transparent 100%);
      color: var(--text);
      border-left: 3px solid var(--accent);
      border-radius: 0 12px 12px 0;
      padding-left: 9px;
    }

    .nav-item.danger:hover {
      background: rgba(224, 92, 103, 0.15);
      color: #e05c67;
    }

    .nav-icon {
      display: flex;
      width: 22px;
      height: 22px;
      place-items: center;
      font-size: 18px;
      flex-shrink: 0;
      text-align: center;
    }

    .nav-label {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      transition: opacity 0.2s ease;
    }

    .left-nav.collapsed .nav-label {
      display: none;
    }

    .left-nav.collapsed .nav-item {
      justify-content: center;
      padding: 0;
    }

    .left-nav.collapsed .nav-item.active {
      border-left: none;
      border-bottom: 3px solid var(--accent);
      border-radius: 12px 12px 0 0;
      padding-bottom: 4px;
    }

    .search-badge {
      margin-left: auto;
      color: var(--text-muted);
      font-size: 16px;
      opacity: 0.6;
    }

    .left-nav.collapsed .search-badge {
      display: none;
    }

    .theme-item {
      position: relative;
    }

    .theme-item::before {
      content: '';
      position: absolute;
      left: 8px;
      top: 50%;
      transform: translateY(-50%);
      width: 3px;
      height: 0;
      border-radius: 0 3px 3px 0;
      background: var(--theme-accent, var(--accent));
      transition: height 0.2s ease;
    }

    .theme-item.active::before {
      height: calc(100% - 16px);
    }

    .left-nav.collapsed .theme-item::before {
      left: 50%;
      top: auto;
      bottom: 0;
      transform: translateX(-50%);
      width: 0;
      height: 3px;
      border-radius: 3px 3px 0 0;
    }

    .left-nav.collapsed .theme-item.active::before {
      width: calc(100% - 16px);
    }

    /* Mood Chips */
    .mood-chips {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .mood-chip {
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 40px;
      padding: 0 12px;
      border: 1px solid rgba(255,255,255,0.06);
      border-radius: 10px;
      background: rgba(255,255,255,0.03);
      color: var(--text-muted);
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      text-align: left;
      transition: all 0.2s ease;
      white-space: nowrap;
    }

    .mood-chip:hover {
      border-color: rgba(255,255,255,0.12);
      background: rgba(255,255,255,0.08);
      color: var(--text);
      transform: translateX(2px);
    }

    .mood-chip-icon {
      font-size: 16px;
      flex-shrink: 0;
    }

    .mood-chip-label {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .left-nav.collapsed .mood-chip-label {
      display: none;
    }

    .left-nav.collapsed .mood-chip {
      justify-content: center;
      padding: 0;
    }

    .nav-footer {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 16px 12px 20px;
      border-top: 1px solid rgba(255,255,255,0.06);
    }

    @media (max-width: 1024px) {
      .left-nav {
        position: fixed;
        left: 0;
        top: 0;
        bottom: 0;
        transform: translateX(-100%);
        box-shadow: 4px 0 30px rgba(0,0,0,0.5);
        transition: transform 0.3s cubic-bezier(0.4, 0, 0.2, 1);
      }
      
      .left-nav.open {
        transform: translateX(0);
      }
      
      .left-nav.collapsed {
        width: 220px;
      }

      .collapse-toggle {
        display: none;
      }
    }
  </style>
</aside>