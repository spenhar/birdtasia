/**
 * Birdtasia audio player
 * — interstitial confirmation before first play
 * — position persistence across sessions
 * — Media Session API for lock-screen / OS controls
 * — robust buffering & error recovery for long-form audio
 */

const STORAGE_KEY = 'birdtasia-playback';
const SAVE_INTERVAL_MS = 5000;

const audio = document.getElementById('audio');
const player = document.getElementById('player');
const playBtn = document.getElementById('player-play');
const progressBar = document.getElementById('progress-bar');
const progressFill = document.getElementById('progress-fill');
const progressBuffer = document.getElementById('progress-buffer');
const timeCurrent = document.getElementById('time-current');
const timeDuration = document.getElementById('time-duration');
const statusEl = document.getElementById('player-status');
const interstitial = document.getElementById('play-interstitial');

let hasConfirmed = false;
let saveTimer = null;
let wakeLock = null;

// ── Utilities ──────────────────────────────────────────────

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

function setStatus(msg, isError = false) {
  statusEl.textContent = msg;
  statusEl.classList.toggle('player__status--error', isError);
}

function loadSavedPosition() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return 0;
    const { time, duration } = JSON.parse(raw);
    // Discard if file duration changed significantly
    if (duration && audio.duration && Math.abs(duration - audio.duration) > 5) return 0;
    return typeof time === 'number' ? time : 0;
  } catch {
    return 0;
  }
}

function savePosition() {
  if (!audio.duration) return;
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ time: audio.currentTime, duration: audio.duration })
    );
  } catch {
    // Storage full or private browsing — ignore
  }
}

function startSaveTimer() {
  stopSaveTimer();
  saveTimer = setInterval(savePosition, SAVE_INTERVAL_MS);
}

function stopSaveTimer() {
  if (saveTimer) {
    clearInterval(saveTimer);
    saveTimer = null;
  }
}

// ── Wake lock (keep screen on during playback) ─────────────

async function requestWakeLock() {
  if (!('wakeLock' in navigator)) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; });
  } catch {
    // Permission denied or unsupported — fine
  }
}

async function releaseWakeLock() {
  if (wakeLock) {
    await wakeLock.release();
    wakeLock = null;
  }
}

// Re-acquire wake lock when tab becomes visible again
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && !audio.paused) {
    await requestWakeLock();
  }
});

// ── Media Session API ──────────────────────────────────────

function setupMediaSession() {
  if (!('mediaSession' in navigator)) return;

  navigator.mediaSession.metadata = new MediaMetadata({
    title: 'Birdtasia',
    artist: '',
    album: 'Birdtasia',
  });

  navigator.mediaSession.setActionHandler('play', () => play());
  navigator.mediaSession.setActionHandler('pause', () => pause());
  navigator.mediaSession.setActionHandler('seekbackward', () => {
    audio.currentTime = Math.max(0, audio.currentTime - 15);
  });
  navigator.mediaSession.setActionHandler('seekforward', () => {
    audio.currentTime = Math.min(audio.duration, audio.currentTime + 15);
  });
  navigator.mediaSession.setActionHandler('seekto', (details) => {
    if (details.seekTime != null) audio.currentTime = details.seekTime;
  });
}

function updateMediaSessionState() {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing';
}

// ── UI updates ─────────────────────────────────────────────

function updateProgress() {
  if (!audio.duration) return;
  const pct = (audio.currentTime / audio.duration) * 100;
  progressFill.style.width = `${pct}%`;
  progressBar.setAttribute('aria-valuenow', Math.round(pct));
  timeCurrent.textContent = formatTime(audio.currentTime);
}

function updateBuffer() {
  if (!audio.duration || !audio.buffered.length) return;
  const end = audio.buffered.end(audio.buffered.length - 1);
  progressBuffer.style.width = `${(end / audio.duration) * 100}%`;
}

function setPlayingUI(playing) {
  playBtn.setAttribute('aria-pressed', String(playing));
  playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  updateMediaSessionState();
}

// ── Playback ───────────────────────────────────────────────

async function prepareAudio() {
  if (audio.preload === 'none') {
    audio.preload = 'auto';
    audio.load();
  }

  return new Promise((resolve, reject) => {
    if (audio.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA) {
      resolve();
      return;
    }

    setStatus('Loading audio…');
    playBtn.classList.add('is-loading');

    const onReady = () => {
      cleanup();
      playBtn.classList.remove('is-loading');
      setStatus('');
      resolve();
    };

    const onError = () => {
      cleanup();
      playBtn.classList.remove('is-loading');
      reject(new Error('Failed to load audio'));
    };

    const cleanup = () => {
      audio.removeEventListener('canplaythrough', onReady);
      audio.removeEventListener('error', onError);
    };

    audio.addEventListener('canplaythrough', onReady, { once: true });
    audio.addEventListener('error', onError, { once: true });
  });
}

async function play() {
  try {
    if (!hasConfirmed) {
      openInterstitial();
      return;
    }

    await prepareAudio();
    await audio.play();
    setPlayingUI(true);
    player.hidden = false;
    document.body.classList.add('player-visible');
    await requestWakeLock();
    startSaveTimer();
  } catch (err) {
    setStatus('Playback failed — tap play to retry.', true);
    setPlayingUI(false);
    console.error(err);
  }
}

function pause() {
  audio.pause();
  setPlayingUI(false);
  releaseWakeLock();
  stopSaveTimer();
  savePosition();
}

function togglePlay() {
  if (audio.paused) {
    play();
  } else {
    pause();
  }
}

async function confirmAndPlay() {
  hasConfirmed = true;
  interstitial.close();
  showPlayer();
  await play();
}

function showPlayer() {
  player.hidden = false;
  document.body.classList.add('player-visible');
}

// ── Seek ───────────────────────────────────────────────────

function seekToRatio(ratio) {
  if (!audio.duration) return;
  audio.currentTime = Math.max(0, Math.min(1, ratio)) * audio.duration;
  updateProgress();
  savePosition();
}

function handleProgressClick(e) {
  const rect = progressBar.getBoundingClientRect();
  seekToRatio((e.clientX - rect.left) / rect.width);
}

function handleProgressKey(e) {
  if (!audio.duration) return;
  const step = e.shiftKey ? 60 : 10;
  if (e.key === 'ArrowRight') {
    e.preventDefault();
    audio.currentTime = Math.min(audio.duration, audio.currentTime + step);
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault();
    audio.currentTime = Math.max(0, audio.currentTime - step);
  }
}

// Pointer drag seeking
let isDragging = false;

progressBar.addEventListener('pointerdown', (e) => {
  isDragging = true;
  progressBar.setPointerCapture(e.pointerId);
  handleProgressClick(e);
});

progressBar.addEventListener('pointermove', (e) => {
  if (isDragging) handleProgressClick(e);
});

progressBar.addEventListener('pointerup', () => { isDragging = false; });
progressBar.addEventListener('click', handleProgressClick);
progressBar.addEventListener('keydown', handleProgressKey);

// ── Audio events ───────────────────────────────────────────

audio.addEventListener('loadedmetadata', () => {
  timeDuration.textContent = formatTime(audio.duration);
  const saved = loadSavedPosition();
  if (saved > 0 && saved < audio.duration - 10) {
    audio.currentTime = saved;
    timeCurrent.textContent = formatTime(saved);
  }
});

audio.addEventListener('timeupdate', updateProgress);
audio.addEventListener('progress', updateBuffer);

audio.addEventListener('play', () => {
  setPlayingUI(true);
  startSaveTimer();
});

audio.addEventListener('pause', () => {
  setPlayingUI(false);
  stopSaveTimer();
  savePosition();
});

audio.addEventListener('ended', () => {
  setPlayingUI(false);
  releaseWakeLock();
  stopSaveTimer();
  localStorage.removeItem(STORAGE_KEY);
  setStatus('End of piece.');
});

audio.addEventListener('waiting', () => setStatus('Buffering…'));
audio.addEventListener('playing', () => setStatus(''));
audio.addEventListener('stalled', () => setStatus('Connection slow — buffering…'));

audio.addEventListener('error', () => {
  setStatus('Audio error — check your connection and try again.', true);
  setPlayingUI(false);
});

// Save position before leaving
window.addEventListener('pagehide', savePosition);

// ── Interstitial & triggers ────────────────────────────────

function openInterstitial() {
  interstitial.showModal();
  document.getElementById('interstitial-title')?.focus({ preventScroll: true });
}

document.querySelectorAll('[data-play-trigger]').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (hasConfirmed && !audio.paused) return;
    if (hasConfirmed) {
      play();
    } else {
      openInterstitial();
    }
  });
});

document.querySelector('[data-interstitial-confirm]')
  ?.addEventListener('click', confirmAndPlay);

document.querySelector('[data-interstitial-cancel]')
  ?.addEventListener('click', () => interstitial.close());

interstitial.addEventListener('cancel', (e) => e.preventDefault());

playBtn.addEventListener('click', togglePlay);

setupMediaSession();
