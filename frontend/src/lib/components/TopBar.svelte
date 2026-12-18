<script>
  let {
    user,
    searchQuery = $bindable(''),
    activeView = 'home',
    showLyrics = $bindable(false),
    showQueue = $bindable(false),
    navOpen = false,
    onToggleNav = () => {},
    navigate = () => {},
    onLogout = () => {},
  } = $props();
  let searchFocused = $state(false);

  function getGreeting() {
    const hour = new Date().getHours();
    if (hour < 12) return 'morning';
    if (hour < 18) return 'afternoon';
    return 'evening';
  }

  function getViewLabel(view) {
    const labels = {
      home: 'Home',
      search: 'Search',
      radio: 'Radio',
      'new-releases': 'New Releases',
      favorites: 'Favorites',
      playlists: 'Playlists',
      albums: 'Albums',
      artists: 'Artists',
      settings: 'Settings',
      mood: 'Mood',
      artist: 'Artist',
      album: 'Album',
      'catalog-playlist': 'Playlist',
    };
    return labels[view] || view;
  }
</script>

<header class="topbar" aria-label="Top navigation">
  <div class="topbar-left">
    <button class="nav-toggle" aria-label={navOpen ? 'Close navigation' : 'Open navigation'} onclick={onToggleNav} aria-expanded={navOpen}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <line x1="3" y1="12" x2="21" y2="12"></line>
        <line x1="3" y1="6" x2="21" y2="6"></line>
        <line x1="3" y1="18" x2="21" y2="18"></line>
      </svg>
    </button>
    <div class="breadcrumb" aria-label="Breadcrumb">
      {#if activeView !== 'home'}
        <span class="breadcrumb-sep" aria-hidden="true">/</span>
        <span class="breadcrumb-current">{getViewLabel(activeView)}</span>
      {:else}
        <span class="greeting">Good {getGreeting()}, {user?.username || 'Listener'}</span>
      {/if}
    </div>
  </div>

  <div class="topbar-center">
    <div class="search-container" class:focused={searchFocused}>
      <svg class="search-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
      <input
        type="search"
        class="search-input"
        placeholder="What do you want to listen to?"
        bind:value={searchQuery}
        aria-label="Search music"
        onfocus={() => { searchFocused = true; navigate('search'); }}
        onblur={() => { searchFocused = false; }}
        onkeydown={(e) => { if (e.key === 'Enter' && searchQuery.trim()) { navigate('search'); searchFocused = false; } }}
      />
      {#if searchQuery}
        <button class="search-clear" aria-label="Clear search" onclick={() => { searchQuery = ''; }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
        </button>
      {/if}
    </div>
  </div>

  <div class="topbar-right">
    <div class="user-menu">
      <button class="user-avatar" aria-label="User menu" aria-expanded={false} aria-haspopup="true">
        {#if user?.avatar}
          <img src={user.avatar} alt="" />
        {:else}
          <span>{user?.username?.charAt(0)?.toUpperCase() || 'U'}</span>
        {/if}
      </button>
      <div class="user-dropdown" role="menu">
        <div class="dropdown-header">
          <span class="dropdown-name">{user?.username}</span>
          <span class="dropdown-email">{user?.email}</span>
        </div>
        <button class="dropdown-item" role="menuitem" onclick={() => navigate('settings')}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>
          <span>Settings</span>
        </button>
        <button class="dropdown-item danger" role="menuitem" onclick={onLogout}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
          <span>Log out</span>
        </button>
      </div>
    </div>
    <div class="topbar-actions">
      <button class="icon-btn" aria-label="Lyrics" aria-pressed={showLyrics} onclick={() => { showLyrics = !showLyrics; if (showLyrics) showQueue = false; }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path></svg>
      </button>
      <button class="icon-btn" aria-label="Queue" aria-pressed={showQueue} onclick={() => { showQueue = !showQueue; if (showQueue) showLyrics = false; }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line><line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line><line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line><line x1="1" y1="14" x2="7" y2="14"></line></svg>
      </button>
    </div>
  </div>
</header>

<style>
  .topbar {
    position: sticky;
    top: 0;
    z-index: 50;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 24px;
    height: 64px;
    padding: 0 24px;
    background: rgba(29, 21, 11, 0.8);
    backdrop-filter: blur(20px) saturate(140%);
    -webkit-backdrop-filter: blur(20px) saturate(140%);
    border-bottom: 1px solid rgba(255,255,255,0.06);
  }

  .topbar-left,
  .topbar-center,
  .topbar-right {
    display: flex;
    align-items: center;
  }

  .topbar-left {
    gap: 16px;
    min-width: 200px;
  }

  .topbar-center {
    flex: 1;
    max-width: 600px;
    justify-content: center;
  }

  .topbar-right {
    gap: 12px;
    min-width: 200px;
    justify-content: flex-end;
  }

  .nav-toggle {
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

  .nav-toggle:hover {
    border-color: rgba(255,255,255,0.15);
    background: rgba(255,255,255,0.08);
    color: var(--text);
  }

  @media (min-width: 1025px) {
    .nav-toggle {
      display: none;
    }
  }

  .breadcrumb {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--text-muted);
    font-size: 13px;
  }

  .breadcrumb-sep {
    color: rgba(255,255,255,0.15);
  }

  .breadcrumb-current {
    color: var(--text);
    font-weight: 550;
  }

  .greeting {
    color: var(--text-muted);
    font-size: 13px;
  }

  /* Search */
  .search-container {
    position: relative;
    width: 100%;
    max-width: 500px;
  }

  .search-container.focused {
    transform: scale(1.02);
  }

  .search-input {
    width: 100%;
    height: 44px;
    padding: 0 48px 0 48px;
    border: 1px solid rgba(255,255,255,0.1);
    border-radius: 999px;
    background: rgba(255,255,255,0.05);
    color: var(--text);
    font-size: 14px;
    transition: all 0.2s ease;
  }

  .search-input::placeholder {
    color: var(--text-muted);
  }

  .search-input:focus {
    outline: none;
    border-color: var(--accent);
    background: rgba(255,255,255,0.08);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 20%, transparent);
  }

  .search-icon {
    position: absolute;
    left: 16px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--text-muted);
    pointer-events: none;
    transition: color 0.2s ease;
  }

  .search-container.focused .search-icon {
    color: var(--accent);
  }

  .search-clear {
    position: absolute;
    right: 12px;
    top: 50%;
    transform: translateY(-50%);
    display: grid;
    width: 28px;
    height: 28px;
    place-items: center;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    transition: all 0.2s ease;
  }

  .search-clear:hover {
    background: rgba(255,255,255,0.1);
    color: var(--text);
  }

  /* User Menu */
  .user-menu {
    position: relative;
  }

  .user-avatar {
    display: grid;
    width: 36px;
    height: 36px;
    place-items: center;
    border: 1px solid rgba(255,255,255,0.1);
    border-radius: 50%;
    background: linear-gradient(135deg, var(--accent), var(--accent-soft));
    color: #1a1408;
    font-weight: 700;
    font-size: 14px;
    cursor: pointer;
    overflow: hidden;
    transition: all 0.2s ease;
  }

  .user-avatar:hover {
    border-color: var(--accent);
    transform: scale(1.05);
  }

  .user-avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .user-dropdown {
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    min-width: 200px;
    padding: 8px;
    border: 1px solid rgba(255,255,255,0.1);
    border-radius: 12px;
    background: var(--bg-panel);
    backdrop-filter: blur(20px);
    box-shadow: 0 20px 50px rgba(0,0,0,0.4);
    opacity: 0;
    visibility: hidden;
    transform: translateY(-8px);
    transition: all 0.2s ease;
    z-index: 100;
  }

  .user-menu:hover .user-dropdown,
  .user-menu:focus-within .user-dropdown {
    opacity: 1;
    visibility: visible;
    transform: translateY(0);
  }

  .dropdown-header {
    padding: 8px 12px;
    border-bottom: 1px solid rgba(255,255,255,0.06);
  }

  .dropdown-name {
    display: block;
    font-size: 14px;
    font-weight: 600;
    color: var(--text);
  }

  .dropdown-email {
    display: block;
    font-size: 12px;
    color: var(--text-muted);
    margin-top: 2px;
  }

  .dropdown-item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 10px 12px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--text);
    font-size: 13px;
    cursor: pointer;
    text-align: left;
    transition: all 0.2s ease;
  }

  .dropdown-item:hover {
    background: rgba(255,255,255,0.06);
  }

  .dropdown-item.danger:hover {
    background: rgba(224, 92, 103, 0.1);
    color: #e05c67;
  }

  /* Topbar Actions */
  .topbar-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .icon-btn {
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

  .icon-btn:hover {
    border-color: rgba(255,255,255,0.15);
    background: rgba(255,255,255,0.08);
    color: var(--text);
  }

  .icon-btn[aria-pressed="true"] {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 15%, transparent);
    color: var(--accent);
  }

  /* Mobile */
  @media (max-width: 768px) {
    .topbar {
      padding: 0 16px;
    }

    .topbar-left {
      min-width: 0;
    }

    .breadcrumb {
      display: none;
    }

    .topbar-center {
      max-width: none;
    }

    .search-input {
      height: 40px;
      font-size: 16px; /* Prevent zoom on iOS */
    }

    .topbar-right {
      min-width: 0;
    }

    .user-avatar {
      width: 32px;
      height: 32px;
      font-size: 12px;
    }
  }
</style>