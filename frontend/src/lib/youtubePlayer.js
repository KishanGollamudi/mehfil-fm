let YT = null;
let player = null;
let playerReady = false;
let pendingVideoId = null;
let isDestroyed = false;
let iframeApiLoaded = false;
let iframeApiLoading = false;

const PLAYER_WIDTH = 200;
const PLAYER_HEIGHT = 200;

function loadIframeApi() {
  if (iframeApiLoaded || iframeApiLoading) return Promise.resolve();
  iframeApiLoading = true;
  return new Promise((resolve, reject) => {
    const existingScript = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (existingScript) {
      existingScript.addEventListener('load', () => {
        iframeApiLoaded = true;
        iframeApiLoading = false;
        resolve();
      });
      existingScript.addEventListener('error', () => {
        iframeApiLoading = false;
        reject(new Error('Failed to load YouTube IFrame API'));
      });
      return;
    }

    window.onYouTubeIframeAPIReady = () => {
      YT = window.YT;
      iframeApiLoaded = true;
      iframeApiLoading = false;
      if (pendingVideoId) {
        loadVideo(pendingVideoId);
        pendingVideoId = null;
      }
      resolve();
    };

    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => {
      iframeApiLoading = false;
      reject(new Error('Failed to load YouTube IFrame API'));
    };
    document.head.appendChild(script);
  });
}

function createPlayerContainer() {
  let container = document.getElementById('youtube-mini-player');
  if (container) return container;

  container = document.createElement('div');
  container.id = 'youtube-mini-player';
  container.style.cssText = `
    position: fixed;
    bottom: 100px;
    right: 16px;
    width: ${PLAYER_WIDTH}px;
    height: ${PLAYER_HEIGHT}px;
    z-index: 99;
    background: #000;
    border-radius: 8px;
    overflow: hidden;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
    display: none;
    flex-direction: column;
  `;
  container.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');

  const iframe = document.createElement('iframe');
  iframe.id = 'youtube-iframe';
  iframe.style.cssText = `
    width: 100%;
    height: 100%;
    border: none;
    display: block;
  `;
  iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
  container.appendChild(iframe);

  const errorOverlay = document.createElement('div');
  errorOverlay.id = 'youtube-error-overlay';
  errorOverlay.style.cssText = `
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: rgba(0, 0, 0, 0.9);
    color: #fff;
    display: none;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 16px;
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

  document.body.appendChild(container);
  return container;
}

function showError(videoId) {
  const container = document.getElementById('youtube-mini-player');
  if (!container) return;
  const errorOverlay = document.getElementById('youtube-error-overlay');
  const watchLink = document.getElementById('youtube-watch-link');
  if (errorOverlay && watchLink) {
    watchLink.href = `https://www.youtube.com/watch?v=${videoId}`;
    errorOverlay.style.display = 'flex';
  }
  const iframe = document.getElementById('youtube-iframe');
  if (iframe) iframe.style.display = 'none';
}

function hideError() {
  const errorOverlay = document.getElementById('youtube-error-overlay');
  const iframe = document.getElementById('youtube-iframe');
  if (errorOverlay) errorOverlay.style.display = 'none';
  if (iframe) iframe.style.display = 'block';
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
  if (event.data === YT.PlayerState.PLAYING) {
    hideError();
  } else if (event.data === YT.PlayerState.ENDED) {
    if (window.youtubePlayerCallbacks?.onEnded) {
      window.youtubePlayerCallbacks.onEnded();
    }
  } else if (event.data === YT.PlayerState.PAUSED) {
    if (window.youtubePlayerCallbacks?.onPause) {
      window.youtubePlayerCallbacks.onPause();
    }
  } else if (event.data === YT.PlayerState.BUFFERING) {
    if (window.youtubePlayerCallbacks?.onBuffering) {
      window.youtubePlayerCallbacks.onBuffering();
    }
  }
}

function onPlayerError(event) {
  if (event.data === 101 || event.data === 150) {
    const videoId = player?.getVideoData?.()?.video_id || pendingVideoId;
    if (videoId) showError(videoId);
  }
}

function initPlayer(videoId) {
  const container = createPlayerContainer();
  const iframe = document.getElementById('youtube-iframe');
  if (!iframe || !YT) return;

  if (player) {
    player.destroy();
    player = null;
  }

  player = new YT.Player('youtube-iframe', {
    width: PLAYER_WIDTH,
    height: PLAYER_HEIGHT,
    videoId: videoId,
    playerVars: {
      origin: window.location.origin,
      rel: 0,
      modestbranding: 1,
      controls: 0,
      disablekb: 1,
      fs: 0,
      iv_load_policy: 3,
      playsinline: 1,
    },
    events: {
      onReady: () => {
        playerReady = true;
        showPlayer();
        if (window.youtubePlayerCallbacks?.onReady) {
          window.youtubePlayerCallbacks.onReady();
        }
      },
      onStateChange: onPlayerStateChange,
      onError: onPlayerError,
    },
  });
}

async function loadVideo(videoId) {
  if (!videoId) return;
  await loadIframeApi();
  if (isDestroyed) return;
  if (!YT) {
    pendingVideoId = videoId;
    return;
  }
  if (player && playerReady) {
    player.loadVideoById(videoId);
    hideError();
    showPlayer();
  } else {
    initPlayer(videoId);
  }
}

function play() {
  if (player && playerReady) {
    player.playVideo();
  }
}

function pause() {
  if (player && playerReady) {
    player.pauseVideo();
  }
}

function stop() {
  if (player && playerReady) {
    player.stopVideo();
  }
}

function seek(seconds) {
  if (player && playerReady) {
    player.seekTo(seconds, true);
  }
}

function setVolume(volume) {
  if (player && playerReady) {
    player.setVolume(Math.round(volume * 100));
  }
}

function getCurrentTime() {
  if (player && playerReady) {
    return player.getCurrentTime() || 0;
  }
  return 0;
}

function getDuration() {
  if (player && playerReady) {
    return player.getDuration() || 0;
  }
  return 0;
}

function getPlayerState() {
  if (player && playerReady) {
    return player.getPlayerState();
  }
  return -1;
}

function destroy() {
  isDestroyed = true;
  if (player) {
    player.destroy();
    player = null;
    playerReady = false;
  }
  hidePlayer();
  pendingVideoId = null;
}

function isPlaying() {
  return player && playerReady && player.getPlayerState() === YT.PlayerState.PLAYING;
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