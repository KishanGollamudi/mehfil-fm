import { youtubePlayer } from './youtubePlayer.js';

class AudioPlayer {
  queue = $state([]);
  currentIndex = $state(-1);
  isPlaying = $state(false);
  currentTime = $state(0);
  duration = $state(0);
  volume = $state(0.8);
  eqLow = $state(0);
  eqMid = $state(0);
  eqHigh = $state(0);
  masterGain = $state(1);
  errorMessage = $state('');
  currentTrack = $derived(this.queue[this.currentIndex] ?? null);
  effectiveDuration = $derived(
    (Number.isFinite(this.duration) && this.duration > 0)
      ? this.duration
      : (Number.isFinite(this.currentTrack?.duration) && this.currentTrack.duration > 0
          ? this.currentTrack.duration
          : 0)
  );

  audioEl = null;
  audioContext = null;
  gainNode = null;
  lowFilter = null;
  midFilter = null;
  highFilter = null;
  skipTimer = null;
  initialized = false;
  _skipping = false;
  _consecutiveErrors = 0;
  queueExtensionPending = false;
  queueExtensionId = 0;
  playedTrackIds = new Set();
  getRecommendations = null;
  _usingYouTube = $state(false);
  _youtubePollTimer = null;
  _prefetchedTrackId = null;
  _prefetchDebounceTimer = null;

  initAudioChain(audioEl) {
    if (!audioEl || this.initialized) return;

    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      this.errorMessage = 'Web Audio is not supported by this browser.';
      return;
    }

    this.audioEl = audioEl;
    this.audioContext = new AudioContextClass();

    const source = this.audioContext.createMediaElementSource(audioEl);
    const compressor = this.audioContext.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 6;
    compressor.ratio.value = 2;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.25;

    this.lowFilter = this.audioContext.createBiquadFilter();
    this.lowFilter.type = 'lowshelf';
    this.lowFilter.frequency.value = 200;

    this.midFilter = this.audioContext.createBiquadFilter();
    this.midFilter.type = 'peaking';
    this.midFilter.frequency.value = 1000;
    this.midFilter.Q.value = 1;

    this.highFilter = this.audioContext.createBiquadFilter();
    this.highFilter.type = 'highshelf';
    this.highFilter.frequency.value = 6000;

    this.gainNode = this.audioContext.createGain();
    this.updateGain();

    source
      .connect(compressor)
      .connect(this.lowFilter)
      .connect(this.midFilter)
      .connect(this.highFilter)
      .connect(this.gainNode)
      .connect(this.audioContext.destination);

    audioEl.addEventListener('ended', this.onEnded);
    audioEl.addEventListener('timeupdate', this.onTimeUpdate);
    audioEl.addEventListener('durationchange', this.onTimeUpdate);
    audioEl.addEventListener('error', this.onError);
    audioEl.addEventListener('play', this.onPlay);
    audioEl.addEventListener('pause', this.onPause);
    this.initialized = true;
  }

  onEnded = () => {
    if (this._usingYouTube) return;
    this.next();
  };

  onTimeUpdate = () => {
    if (this._usingYouTube) return;
    if (!this.audioEl) return;
    const t = this.audioEl.currentTime;
    this.currentTime = Number.isFinite(t) && t >= 0 ? t : 0;
    const d = this.audioEl.duration;
    this.duration = Number.isFinite(d) && d > 0 ? d : 0;

    // Pre-fetch next track at ~20% progress
    if (this.duration > 0 && this.currentTime / this.duration >= 0.2) {
      this.maybePrefetchNextTrack();
    }
  };

  onError = () => {
    if (this._skipping) return;
    const messages = {
      1: 'Playback was interrupted.',
      2: 'A network error interrupted playback.',
      3: 'This audio could not be decoded.',
      4: 'This audio format or source is unavailable.',
    };
    const code = this.audioEl?.error?.code;
    this.errorMessage = messages[code] || 'Unable to play this track.';
    this._consecutiveErrors += 1;
    if (this._consecutiveErrors >= 3) {
      this.errorMessage = 'Multiple tracks failed. Check your connection and try again.';
      this.skip();
      return;
    }

    if (this.skipTimer) clearTimeout(this.skipTimer);
    this.skipTimer = setTimeout(() => {
      this.skipTimer = null;
      this._skipInternal();
    }, 1500);
  };

  onPlay = () => {
    this.isPlaying = true;
    this.errorMessage = '';
    this._consecutiveErrors = 0;
    this.maybePrefetchNextTrack();
  };

  onPause = () => {
    this.isPlaying = false;
  };

  async playTrack(index) {
    if (!this.audioEl || index < 0 || index >= this.queue.length) return;
    this._skipping = true;
    if (this.skipTimer) {
      clearTimeout(this.skipTimer);
      this.skipTimer = null;
    }

    // Stop whichever player is currently active before switching
    this._stopYouTubePoll();
    if (this._usingYouTube) {
      youtubePlayer.destroy();
      this._usingYouTube = false;
    }
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.removeAttribute("src");
      this.audioEl.load();
    }

    this.currentIndex = index;
    const track = this.queue[index];
    this.playedTrackIds.add(track.videoId);
    this.currentTime = 0;
    this.duration = Number.isFinite(track.duration)
      ? track.duration
      : 0;
    this.errorMessage = '';

    // Check if we already know this is a YouTube fallback
    if (track.__youtubeFallback && track.__youtubeVideoId) {
      this._usingYouTube = true;
      this._startYouTubePoll();
      youtubePlayer.loadVideo(track.__youtubeVideoId);
      youtubePlayer.setVolume(this.volume);
      window.youtubePlayerCallbacks.onReady = () => {
        youtubePlayer.play();
        this.isPlaying = true;
        this._startYouTubePoll();
      };
      window.youtubePlayerCallbacks.onEnded = () => {
        this._stopYouTubePoll();
        this.next();
      };
      window.youtubePlayerCallbacks.onPause = () => {
        this.isPlaying = false;
      };
      queueMicrotask(() => { this._skipping = false; });
      return;
    }

    // Fetch stream info to detect YouTube fallback
    let streamResponse;
    try {
      const response = await fetch(`/stream?id=${encodeURIComponent(track.videoId)}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        redirect: 'manual', // Don't follow redirects automatically
      });

      if (response.status === 200) {
        const data = await response.json();
        if (data.type === 'youtube' && data.videoId) {
          // Mark track as YouTube fallback for future plays
          track.__youtubeFallback = true;
          track.__youtubeVideoId = data.videoId;
          this._usingYouTube = true;
          this._startYouTubePoll();
          youtubePlayer.loadVideo(data.videoId);
          youtubePlayer.setVolume(this.volume);
          window.youtubePlayerCallbacks.onReady = () => {
            youtubePlayer.play();
        this.isPlaying = true;
        this._startYouTubePoll();
            this.maybePrefetchNextTrack();
          };
          window.youtubePlayerCallbacks.onEnded = () => {
            this._stopYouTubePoll();
            this.next();
          };
          window.youtubePlayerCallbacks.onPause = () => {
            this.isPlaying = false;
          };
          queueMicrotask(() => { this._skipping = false; });
          return;
        }
      } else if (response.status === 302) {
        // Standard redirect - get the audio URL
        const audioUrl = response.headers.get('Location');
        if (audioUrl) {
          streamResponse = audioUrl;
        }
      }
    } catch (error) {
      // If fetch fails, fall back to direct audio element approach
      console.warn('Stream pre-fetch failed, falling back to direct playback:', error);
    }

    // Standard audio playback
    this._usingYouTube = false;
    this._stopYouTubePoll();

    if (streamResponse) {
      this.audioEl.src = streamResponse;
    } else {
      this.audioEl.src = `/stream?id=${encodeURIComponent(track.videoId)}`;
    }

    try {
      if (this.audioContext?.state === 'suspended') await this.audioContext.resume();
      await this.audioEl.play();
      this.maybePrefetchNextTrack();
    } catch (error) {
      this.isPlaying = false;
      this.errorMessage = error?.name === 'NotAllowedError'
        ? 'Press to allow audio playback.'
        : 'Unable to start playback.';
    } finally {
      queueMicrotask(() => { this._skipping = false; });
    }
  }

  loadQueue(tracks, index = 0) {
    this.queueExtensionId += 1;
    this.queueExtensionPending = false;
    this.queue = Array.isArray(tracks) ? [...tracks] : [];
    this.playedTrackIds = new Set();
    this._prefetchedTrackId = null;
    if (this._prefetchDebounceTimer) {
      clearTimeout(this._prefetchDebounceTimer);
      this._prefetchDebounceTimer = null;
    }
    if (!this.queue.length) {
      this.currentIndex = -1;
      this.skip();
      return;
    }

    const selectedIndex = Math.max(0, Math.min(index, this.queue.length - 1));
    void this.playTrack(selectedIndex);
  }

  togglePlay() {
    if (this._usingYouTube) {
      if (youtubePlayer.isPlaying()) {
        youtubePlayer.pause();
        this.isPlaying = false;
      } else {
        youtubePlayer.play();
        this.isPlaying = true;
        this._startYouTubePoll();
      }
      return;
    }
    if (!this.audioEl) return;
    if (this.audioEl.paused) {
      if (this.currentIndex < 0 && this.queue.length) {
        void this.playTrack(0);
      } else if (this.currentIndex >= 0) {
        this.audioEl.play().catch(() => {
          this.errorMessage = 'Unable to resume playback.';
        });
      }
    } else {
      this.audioEl.pause();
    }
  }

  next() {
    if (!this.queue.length) return;
    if (this._usingYouTube) {
      youtubePlayer.destroy();
      this._usingYouTube = false;
    }
    const nextIndex = this.currentIndex + 1;
    if (nextIndex < this.queue.length) void this.playTrack(nextIndex);
    else void this.extendQueue();
  }

  _skipInternal() {
    if (!this.queue.length) {
      this.skip();
      return;
    }
    if (this._usingYouTube) {
      youtubePlayer.destroy();
      this._usingYouTube = false;
    }
    const nextIndex = this.currentIndex + 1;
    if (nextIndex < this.queue.length) void this.playTrack(nextIndex);
    else void this.extendQueue();
  }

  async extendQueue() {
    if (this.queueExtensionPending) return;
    if (!this.getRecommendations || !this.currentTrack) {
      this.skip();
      return;
    }

    this.queueExtensionPending = true;
    const extensionId = ++this.queueExtensionId;
    const currentTrack = this.currentTrack;
    const activeQueue = this.queue;
    try {
      const recommendations = await this.getRecommendations(currentTrack);
      if (extensionId !== this.queueExtensionId
        || this.queue !== activeQueue
        || this.currentTrack?.videoId !== currentTrack.videoId) return;

      const queuedIds = new Set(this.queue.map((track) => track.videoId));
      const additions = recommendations.filter((track) => {
        if (!track?.videoId || this.playedTrackIds.has(track.videoId) || queuedIds.has(track.videoId)) return false;
        queuedIds.add(track.videoId);
        return true;
      }).map((track) => ({
        ...track,
        language: track.language || currentTrack.language,
        genre: track.genre || currentTrack.genre,
        mood: track.mood || currentTrack.mood,
      }));
      if (!additions.length) {
        this.skip();
        return;
      }

      this.queue = [...this.queue, ...additions];
      this.next();
    } catch {
      if (extensionId !== this.queueExtensionId || this.queue !== activeQueue) return;
      this.errorMessage = 'Unable to load radio recommendations.';
      this.skip();
    } finally {
      if (extensionId === this.queueExtensionId) this.queueExtensionPending = false;
    }
  }

  prev() {
    if (!this.queue.length) return;
    if (this._usingYouTube) {
      youtubePlayer.destroy();
      this._usingYouTube = false;
    }
    if (this.currentTime > 3) {
      this.seek(0);
      return;
    }
    void this.playTrack(Math.max(0, this.currentIndex - 1));
  }

  seek(time) {
    const numeric = Number(time);
    if (!Number.isFinite(numeric)) return;

    if (this._usingYouTube) {
      const dur = youtubePlayer.getDuration() || numeric;
      const target = Math.max(0, Math.min(numeric, dur));
      youtubePlayer.seek(target);
      this.currentTime = target;
      return;
    }

    if (!this.audioEl) return;
    const dur = this.effectiveDuration || numeric;
    const target = Math.max(0, Math.min(numeric, dur));
    try {
      this.audioEl.currentTime = target;
      this.currentTime = target;
    } catch (err) {
      this.errorMessage = 'Seeking is not available for this stream.';
    }
  }

  setVolume(value) {
    this.volume = Math.max(0, Math.min(1, Number(value) || 0));
    if (this._usingYouTube) {
      youtubePlayer.setVolume(this.volume);
    }
    this.updateGain();
  }

  setEQ(band, value) {
    const gain = Math.max(-12, Math.min(12, Number(value) || 0));
    if (band === 'low') {
      this.eqLow = gain;
      if (this.lowFilter) this.lowFilter.gain.value = gain;
    } else if (band === 'mid') {
      this.eqMid = gain;
      if (this.midFilter) this.midFilter.gain.value = gain;
    } else if (band === 'high') {
      this.eqHigh = gain;
      if (this.highFilter) this.highFilter.gain.value = gain;
    }
  }

  setMasterGain(value) {
    this.masterGain = Math.max(0, Math.min(2, Number(value) || 0));
    this.updateGain();
  }

  updateGain() {
    if (this.gainNode && this.audioContext) {
      this.gainNode.gain.setTargetAtTime(
        this.volume * this.masterGain,
        this.audioContext.currentTime,
        0.015,
      );
    }
  }

  _startYouTubePoll() {
    if (this._youtubePollTimer) return;
    this._youtubePollTimer = setInterval(() => {
      if (!this._usingYouTube) { this._stopYouTubePoll(); return; }
      if (!youtubePlayer.isActive()) return;
      this.currentTime = youtubePlayer.getCurrentTime();
      const dur = youtubePlayer.getDuration();
      if (dur > 0) this.duration = dur;
    }, 500);
  }

  _stopYouTubePoll() {
    if (this._youtubePollTimer) {
      clearInterval(this._youtubePollTimer);
      this._youtubePollTimer = null;
    }
  }

  // Silent next-track pre-fetch to warm up backend stream_cache
  maybePrefetchNextTrack() {
    if (this._prefetchDebounceTimer) return;
    if (this.queue.length <= 1) return;
    if (this.currentIndex < 0 || this.currentIndex + 1 >= this.queue.length) return;

    const nextTrack = this.queue[this.currentIndex + 1];
    if (!nextTrack?.videoId) return;
    if (this._prefetchedTrackId === nextTrack.videoId) return;

    this._prefetchDebounceTimer = setTimeout(() => {
      this._prefetchDebounceTimer = null;
      const trackToPrefetch = this.queue[this.currentIndex + 1];
      if (!trackToPrefetch?.videoId) return;
      if (this._prefetchedTrackId === trackToPrefetch.videoId) return;

      this._prefetchedTrackId = trackToPrefetch.videoId;
      fetch(`/stream?id=${encodeURIComponent(trackToPrefetch.videoId)}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        keepalive: true,
      }).catch(() => {
        // Silent failure - pre-fetch is best effort
      });
    }, 2000);
  }

  skip() {
    if (this.skipTimer) {
      clearTimeout(this.skipTimer);
      this.skipTimer = null;
    }
    if (this._prefetchDebounceTimer) {
      clearTimeout(this._prefetchDebounceTimer);
      this._prefetchDebounceTimer = null;
    }
    this._prefetchedTrackId = null;
    if (this._usingYouTube) {
      youtubePlayer.destroy();
      this._usingYouTube = false;
    }
    if (!this.audioEl) return;
    this._skipping = true;
    this.audioEl.pause();
    this.audioEl.removeAttribute('src');
    this.audioEl.load();
    this.isPlaying = false;
    this.currentTime = 0;
    this.duration = 0;
    this.currentIndex = -1;
    queueMicrotask(() => { this._skipping = false; });
  }
}

export const player = new AudioPlayer();
