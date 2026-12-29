// --- PRO AUDIO-CALLER (Web Audio API + Keep-Alive + sicherer Fallback) ---
const SOUND_BASE_PATH = "sounds/";
let audioCtx = null;
const audioBufferCache = new Map();
let audioQueue = [];
let isPlayingQueue = false;
let currentSource = null;
let onQueueComplete = null;
let queueDelayTimeout = null;
let keepAliveInterval = null;
let fallbackAudioEl = new Audio();
fallbackAudioEl.preload = "auto";

export function unlockAudioContext() {
  try {
    if (!audioCtx) {
      const AudioContextClass =
        window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) {
        audioCtx = new AudioContextClass();
      }
    }
    if (!audioCtx) return;

    const buffer = audioCtx.createBuffer(1, 1, 22050);
    const source = audioCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(audioCtx.destination);
    source.start(0);

    if (audioCtx.state === "suspended" || audioCtx.state === "interrupted") {
      audioCtx.resume().catch(() => {});
    }
  } catch (e) {
    console.warn("AudioContext Unlock Fehler:", e);
  }
}

export function startAudioKeepAlive() {
  if (keepAliveInterval) return;
  keepAliveInterval = setInterval(() => {
    if (matchEnded || !audioCtx) return;
    try {
      if (audioCtx.state === "suspended" || audioCtx.state === "interrupted") {
        audioCtx.resume().catch(() => {});
      }
      const buffer = audioCtx.createBuffer(1, 1, 22050);
      const source = audioCtx.createBufferSource();
      source.buffer = buffer;
      source.connect(audioCtx.destination);
      source.start(0);
    } catch {}
  }, 4000);
}

export function stopAudioKeepAlive() {
  if (keepAliveInterval) {
    clearInterval(keepAliveInterval);
    keepAliveInterval = null;
  }
}

async function loadSoundBuffer(filename) {
  if (audioBufferCache.has(filename)) {
    return audioBufferCache.get(filename);
  }
  const response = await fetch(`${SOUND_BASE_PATH}${filename}`);
  if (!response.ok) throw new Error(`HTTP ${response.status} für ${filename}`);
  const arrayBuffer = await response.arrayBuffer();
  const decoded = await audioCtx.decodeAudioData(arrayBuffer);
  audioBufferCache.set(filename, decoded);
  return decoded;
}

export function stopCaller() {
  audioQueue = [];
  isPlayingQueue = false;
  onQueueComplete = null;
  if (queueDelayTimeout) {
    clearTimeout(queueDelayTimeout);
    queueDelayTimeout = null;
  }
  if (currentSource) {
    try {
      currentSource.onended = null;
      currentSource.stop();
    } catch {}
    currentSource = null;
  }
  fallbackAudioEl.onended = null;
  fallbackAudioEl.onerror = null;
  fallbackAudioEl.pause();
  fallbackAudioEl.currentTime = 0;
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

async function playNextInQueue() {
  if (audioQueue.length === 0) {
    isPlayingQueue = false;
    const cb = onQueueComplete;
    onQueueComplete = null;
    if (typeof cb === "function") {
      cb();
    }
    return;
  }

  isPlayingQueue = true;
  const item = audioQueue.shift();

  if (item.delayMs) {
    queueDelayTimeout = setTimeout(() => {
      queueDelayTimeout = null;
      playNextInQueue();
    }, item.delayMs);
    return;
  }

  try {
    if (!audioCtx) {
      const AudioContextClass =
        window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) audioCtx = new AudioContextClass();
    }
    if (
      audioCtx &&
      (audioCtx.state === "suspended" || audioCtx.state === "interrupted")
    ) {
      await audioCtx.resume();
    }
    if (!audioCtx || audioCtx.state !== "running") {
      throw new Error("AudioContext nicht running: " + audioCtx?.state);
    }

    const buffer = await loadSoundBuffer(item.file);
    const source = audioCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(audioCtx.destination);
    currentSource = source;

    source.onended = () => {
      currentSource = null;
      playNextInQueue();
    };
    source.start(0);
  } catch (err) {
    console.warn("WebAudio fehlgeschlagen, nutze HTML5 Audio:", item.file, err);
    currentSource = null;
    fallbackAudioEl.onended = () => playNextInQueue();
    fallbackAudioEl.onerror = () => {
      if (item.fallbackText) {
        speakFallback(item.fallbackText, playNextInQueue);
      } else {
        playNextInQueue();
      }
    };
    fallbackAudioEl.src = `${SOUND_BASE_PATH}${item.file}`;
    fallbackAudioEl.play().catch(() => {
      if (item.fallbackText) {
        speakFallback(item.fallbackText, playNextInQueue);
      } else {
        playNextInQueue();
      }
    });
  }
}

export function enqueueCaller(items, interrupt = true, afterDone = null) {
  if (interrupt) {
    stopCaller();
  }
  if (typeof afterDone === "function") {
    const prevCb = onQueueComplete;
    onQueueComplete = prevCb
      ? () => {
          prevCb();
          afterDone();
        }
      : afterDone;
  }
  audioQueue.push(...items);
  if (!isPlayingQueue) {
    playNextInQueue();
  }
}

// Fallback über Browser-Sprachausgabe (nur falls eine MP3 fehlt oder blockiert wird)
function speakFallback(text, onDone) {
  if (!("speechSynthesis" in window) || !text) {
    if (onDone) onDone();
    return;
  }
  try {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-GB";
    utterance.rate = 0.88;
    utterance.pitch = 0.72;
    utterance.onend = () => onDone && onDone();
    utterance.onerror = () => onDone && onDone();
    window.speechSynthesis.speak(utterance);
  } catch {
    if (onDone) onDone();
  }
}
