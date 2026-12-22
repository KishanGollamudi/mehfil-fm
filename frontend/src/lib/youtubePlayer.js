let YT = null;
let player = null;
let playerReady = false;
let pendingVideoId = null;
let iframeApiPromise = null;

const PLAYER_WIDTH = 200;
const PLAYER_HEIGHT = 200;

function loadIframeApi() {
  if (window.YT && window.YT.Player) {
    YT = window.YT;
    return Promise.resolve();
  }
  if (iframeApiPromise) return iframeApiPromise;

  iframeApiPromise = new Promise((resolve, reject) => {
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevCallback === 'function') prevCallback();
      YT = window.YT;
      console.log('[YT] IFrame API ready');
      resolve();
    };

    const existingScript = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existingScript) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api'\;
      script.async = true;
      script.onerror = () => {
        iframeApiPromise = null;
        reject(new Error('Failed to load YouTube IFrame API'));
      };
      document.head.appendChild(script);
    }
  });

  return iframeApiPromise;
}

function createPlayerContainer() {
  let container = document.getElementById('youtube-mini-player');
  if (!container) {
    container = document.createElement('div');
    container.id = 'youtube-mini-player';
    container.style.cssText = `
      position: fixed;
      bottom: 100px;
      right: 16px;
      width: ${PLAYER_WIDTH}px;
      height: ${PLAYER_HEIGHT}px;
      z-index: 9999;
      background: #000;
      border-radius: 8px;
      overflow: hidden;
      box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
      display: flex;
      flex-direction: column;
    `;
    document.body.appendChild(container);
  }

  let mount = document.getElementById('youtube-iframe-mount');
  if (!mount) {
    mount = document.createElement('div');
    mount.id = 'youtube-iframe-mount';
    mount.style.cssText = 'width: 100%; height: 100%;';
    container.insertBefore(mount, container.firstChild);
  }

  let errorOverlay = document.getElementById('youtube-error-overlay');
  if (!errorOverlay) {
    errorOverlay = document.createElement('div');
    errorOverlay.id = 'youtube-error-overlay';
    errorOverlay.style.cssText = `
      position: absolute;
      inset: 0;
      background: rgba(0, 0, 0, 0.9);
      color: #fff;
      display: none;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 12px;
      text-align: center;
      font-size: 12px;
      font-family: system-ui, sans-serif;
      z-index: 10;
    `;
    errorOverlay.innerHTML = `
      <div style="margin-bottom: 8px;">This video cannot be embedded.</div>
      <a id="youtube-watch-link" href="#" target="_blank" rel="noopener noreferrer"
         style="color: #e05c67; text-decoration: underline; font-size: 12px;">
        Watch on YouTube
      </a>
    `;
    container.appendChild(errorOverlay);
  }

  return container;
}

function showError(videoId) {
  const errorOverlay = document.getElementById('youtube-error-overlay');
  const watchLink = document.getElementById('youtube-watch-link');
  if (errorOverlay && watchLink) {
    watchLink.href = `https://www.youtube.com/watch?v=${videoId}`;
    errorOverlay.style.display = 'flex';
  }
}

function hideError() {
  const errorOverlay = document.getElementById('youtube-error-overlay');
  if (errorOverlay) errorOverlay.style.display = 'none';
}

function showPlayer() {
  const container = document.getElementById('youtube-mini-player');
  if (container) container.style.display = 'flex';
}

function hidePlayer() {
  const container = document.getElementById('youtube-mini-player');
  if (container) container.style.display = 'none';
}

function onPlayerStateChange(event) {
  console.log('[YT] state change:', event.data);
  if (!YT) return;
  if (event.data === YT.PlayerState.PLAYING) {
    hideError();
  } else if (event.data === YT.PlayerState.ENDED) {
    window.youtubePlayerCallbacks?.onEnded?.();
  } else if (event.data === YT.PlayerState.PAUSED) {
    window.youtubePlayerCallbacks?.onPause?.();
  } else if (event.data === YT.PlayerState.BUFFERING) {
    window.youtubePlayerCallbacks?.onBuffering?.();
  }
}

function onPlayerError(event) {
  console.error('[YT] player error:', event.data);
  if (event.data === 101 || event.data === 150) {
    const videoId = player?.getVideoData?.()?.video_id || pendingVideoId;
    if (videoId) showError(videoId);
  }
}

function initPlayer(videoId) {
  createPlayerContainer();
  showPlayer();
  hideError();

  if (player) {
    try { player.destroy(); } catch {}
    player = null;
    playerReady = false;
  }

  // YT.Player replaces this div with a properly configured iframe
  let mount = document.getElementById('youtube-iframe-mount');
  if (!mount) {
    const container = document.getElementById('youtube-mini-player');
    mount = document.createElement('div');
    mount.id = 'youtube-iframe-mount';
    mount.style.cssText = 'width: 100%; height: 100%;';
    container.insertBefore(mount, container.firstChild);
  }

  pendingVideoId = videoId;
  console.log('[YT] initializing player for:', videoId);

  player = new YT.Player('youtube-iframe-mount', {
    width: PLAYER_WIDTH,
    height: PLAYER_HEIGHT,
    videoId,
    playerVars: {
      autoplay: 1,
      enablejsapi: 1,
      origin: window.location.origin,
      rel: 0,
      modestbranding: 1,
      controls: 1,
      playsinline: 1,
    },
    events: {
      onReady: (e) => {
        console.log('[YT] player ready for:', videoId);
        playerReady = true;
        showPlayer();
        try {
          e.target.unMute();
          e.target.playVideo();
        } catch (err) {
          console.warn('[YT] play on ready failed:', err);
        }
        window.youtubePlayerCallbacks?.onReady?.();
      },
      onStateChange: onPlayerStateChange,
      onError: onPlayerError,
    },
  });
}

async function loadVideo(videoId) {
  if (!videoId) return;
  console.log('[YT] loadVideo called:', videoId);
  pendingVideoId = videoId;
  createPlayerContainer();
  showPlayer();
  hideError();

  try {
    await loadIframeApi();
  } catch (err) {
    console.error('[YT] API load error:', err);
    showError(videoId);
    return;
  }

  if (player && playerReady) {
    console.log('[YT] reusing player for:', videoId);
    try {
      player.loadVideoById(videoId);
      player.unMute();
      player.playVideo();
    } catch (err) {
      console.warn('[YT] reuse failed, re-initializing:', err);
      initPlayer(videoId);
    }
  } else {
    initPlayer(videoId);
  }
}

function play() {
  if (player && playerReady) {
    player.unMute();
    player.playVideo();
  }
}

function pause() {
  if (player && playerReady) player.pauseVideo();
}

function stop() {
  if (player && playerReady) player.stopVideo();
}

function seek(seconds) {
  if (player && playerReady) player.seekTo(seconds, true);
}

function setVolume(volume) {
  if (player && playerReady) {
    player.unMute();
    player.setVolume(Math.round(volume * 100));
  }
}

function getCurrentTime() {
  return (player && playerReady) ? (player.getCurrentTime() || 0) : 0;
}

function getDuration() {
  return (player && playerReady) ? (player.getDuration() || 0) : 0;
}

function getPlayerState() {
  return (player && playerReady) ? player.getPlayerState() : -1;
}

function destroy() {
  if (player) {
    try { player.stopVideo(); } catch {}
    try { player.destroy(); } catch {}
    player = null;
    playerReady = false;
  }
  hidePlayer();
  pendingVideoId = null;
}

function isPlaying() {
  return Boolean(player && playerReady && YT && player.getPlayerState() === YT.PlayerState.PLAYING);
}

function isActive() {
  return player !== null && playerReady;
}

window.youtubePlayerCallbacks = window.youtubePlayerCallbacks || {};

export const youtubePlayer = {
  loadVideo,
  play,
  pause,
  stop,
  seek,
  setVolume,
  getCurrentTime,
  getDuration,
  getPlayerState,
  destroy,
  isPlaying,
  isActive,
  showPlayer,
  hidePlayer,
};
