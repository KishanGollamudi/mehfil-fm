export const state = $state({
  activeView: 'home',
  activeViewId: '',
  activeTheme: null,
  leftNavCollapsed: false,
  rightPanelOpen: false,
  user: null,
  authMode: 'login',
  authUsername: '',
  authPassword: '',
  authError: '',
  authLoading: false,
  themes: [],
  tracks: [],
  loadingTracks: false,
  searchQuery: '',
  searchResults: { topQuery: null, songs: [], albums: [], artists: [], playlists: [] },
  searching: false,
  playlists: [],
  expandedPlaylist: null,
  expandedItems: [],
  showPlaylistsPanel: false,
  savePopoverTrack: null,
  newPlaylistName: '',
  toastMessage: '',
  toastVisible: false,
  showEQ: false,
  showLyrics: false,
  showQueue: false,
});

export function navigate(view, id = '') {
  state.activeView = view;
  state.activeViewId = id;
  if (view === 'home') {
    state.activeTheme = null;
    state.searchQuery = '';
    state.searchResults = { topQuery: null, songs: [], albums: [], artists: [], playlists: [] };
  }
}

export function selectTheme(theme) {
  state.activeTheme = theme;
  state.activeView = 'mood';
  state.activeViewId = theme.id;
  state.searchQuery = '';
  state.searchResults = { topQuery: null, songs: [], albums: [], artists: [], playlists: [] };
  state.searching = false;
  if (theme.searchable) {
    state.tracks = [];
    state.loadingTracks = false;
    return;
  }
  state.loadingTracks = true;
}

export function notify(message) {
  state.toastMessage = message;
  state.toastVisible = true;
  if (window.toastTimer) clearTimeout(window.toastTimer);
  window.toastTimer = setTimeout(() => {
    state.toastVisible = false;
  }, 2800);
}