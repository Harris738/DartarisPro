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
let run = 0; // steigt bei jedem Abbruch, damit alte Ansagen nicht weiterlaufen
let fallbackAudioEl = new Audio();
fallbackAudioEl.preload = "auto";

// Nach einer anderen App, einem Anruf oder der Bildschirmsperre bleibt der Ton
// auf dem iPhone oft stumm, obwohl er sich als laufend meldet. Deshalb gibt es
// beim ersten Tippen danach einen frischen AudioContext.
let needsFreshContext = false;

function closeContext() {
  audioCtx?.close().catch(() => {});
  audioCtx = null;
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    needsFreshContext = audioCtx !== null;
  } else if (audioCtx && audioCtx.state !== "running") {
    // Klappt auf manchen Geräten schon ohne Tippen, etwa für den DartBot
    audioCtx.resume().catch(() => {});
  }
});

// Wartet, bis der Ton läuft. Beim Berühren einer Taste gibt ihn das iPhone erst
// mit dem Loslassen frei.
async function waitUntilRunning(ms) {
  audioCtx.resume().catch(() => {});
  const end = performance.now() + ms;
  while (audioCtx?.state !== "running" && performance.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

export function unlockAudioContext() {
  try {
    if (audioCtx?.state === "interrupted") needsFreshContext = true;
    if (needsFreshContext) {
      needsFreshContext = false;
      closeContext();
    }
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
    if (!audioCtx) return;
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
  run++;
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

// Bricht das Warten ab, wenn das Gerät nicht antwortet (iPhone nach einer Pause)
const withTimeout = (promise, ms) =>
  Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Zeitüberschreitung")), ms),
    ),
  ]);

// Der DartBot wirft erst nach der Ansage. Deshalb muss es hier immer
// weitergehen, auch wenn der Ton hängt und kein Ende meldet.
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

  const ownRun = run;
  let finished = false;
  const next = () => {
    if (finished || ownRun !== run) return;
    finished = true;
    playNextInQueue();
  };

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
      await waitUntilRunning(1000);
      if (ownRun !== run) return;
    }
    if (!audioCtx || audioCtx.state !== "running") {
      throw new Error("AudioContext nicht running: " + audioCtx?.state);
    }

    const buffer = await withTimeout(loadSoundBuffer(item.file), 4000);
    if (ownRun !== run) return;
    const context = audioCtx;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    currentSource = source;

    source.onended = () => {
      currentSource = null;
      next();
    };
    source.start(0);
    setTimeout(
      () => {
        if (finished || ownRun !== run) return;
        // Ton hängt: Beim nächsten Tippen entsteht ein neuer AudioContext
        currentSource = null;
        if (audioCtx === context) closeContext();
        next();
      },
      buffer.duration * 1000 + 1500,
    );
  } catch (err) {
    if (ownRun !== run) return;
    console.warn("WebAudio fehlgeschlagen, nutze HTML5 Audio:", item.file, err);
    currentSource = null;
    const speak = () => {
      if (finished || ownRun !== run) return;
      speakFallback(item.fallbackText, next);
    };
    fallbackAudioEl.onended = next;
    fallbackAudioEl.onerror = speak;
    fallbackAudioEl.src = `${SOUND_BASE_PATH}${item.file}`;
    fallbackAudioEl.play().catch(speak);
    setTimeout(() => {
      if (finished || ownRun !== run) return;
      if (fallbackAudioEl.currentTime > 0) {
        setTimeout(next, 5000); // läuft noch
        return;
      }
      audioQueue = []; // Ton geht gerade nicht, Rest der Ansage auslassen
      next();
    }, 2500);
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
