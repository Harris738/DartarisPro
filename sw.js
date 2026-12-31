// Speichert die App auf dem Gerät, damit sie ohne Internet startet.
//
// WICHTIG: VERSION bei jeder Veröffentlichung erhöhen, sonst bleibt auf
// installierten Geräten die alte Version. Neue Dateien in APP_FILES eintragen.
const VERSION = "3.21.1";

// Nur ändern, wenn sich vorhandene Ansagen in sounds/ geändert haben
const SOUND_CACHE = "fc-sounds-1";
const APP_CACHE = `fc-app-${VERSION}`;

const APP_FILES = [
  "./",
  "manifest.webmanifest",
  "CSS/base.css",
  "CSS/components.css",
  "CSS/views.css",
  "CSS/arena.css",
  "CSS/stats.css",
  "CSS/training.css",
  "CSS/cricket.css",
  "CSS/friends.css",
  "CSS/board.css",
  "CSS/profile.css",
  "CSS/design.css",
  "fonts/barlow-400-ext.woff2",
  "fonts/barlow-400.woff2",
  "fonts/barlow-500-ext.woff2",
  "fonts/barlow-500.woff2",
  "fonts/barlow-600-ext.woff2",
  "fonts/barlow-600.woff2",
  "fonts/barlow-condensed-500-ext.woff2",
  "fonts/barlow-condensed-500.woff2",
  "fonts/barlow-condensed-600-ext.woff2",
  "fonts/barlow-condensed-600.woff2",
  "Logik/app.js",
  "Logik/auth.js",
  "Logik/board.js",
  "Logik/board-input.js",
  "Logik/board-stats.js",
  "Logik/bob27.js",
  "Logik/bob27-view.js",
  "Logik/bot.js",
  "Logik/cache.js",
  "Logik/config.js",
  "Logik/counter.js",
  "Logik/dart-input.js",
  "Logik/event.js",
  "Logik/tournament.js",
  "Logik/friends.js",
  "Logik/game.js",
  "Logik/game121.js",
  "Logik/game121-view.js",
  "Logik/heatmap.js",
  "Logik/online.js",
  "Logik/online-match.js",
  "Logik/outbox.js",
  "Logik/pwa.js",
  "Logik/stats.js",
  "Logik/stats-view.js",
  "Logik/training.js",
  "Logik/caller.js",
  "Logik/cricket.js",
  "Logik/cricket-view.js",
  "Logik/training-view.js",
  "Logik/touch.js",
  "Logik/ui.js",
  "Logik/screen.js",
  "Logik/language.js",
  "Logik/i18n.js",
  "Logik/en.js",
  "Logik/account.js",
  "Logik/profile-view.js",
  "icons/icon-32.png",
  "icons/icon-180.png",
  "icons/icon-192.png",
];

// Muss zur Version in config.js und auth.js passen
const FIREBASE_FILES = ["app", "auth", "database"].map(
  (name) =>
    `https://www.gstatic.com/firebasejs/10.7.1/firebase-${name}.js`,
);

const SOUND_FILES = [
  ...Array.from({ length: 181 }, (_, score) => `${score}.mp3`),
  "game_on.mp3",
  "game_shot_leg.mp3",
  "game_shot_set.mp3",
  "game_shot_match.mp3",
  "no_score.mp3",
  "you_require.mp3",
].map((file) => `sounds/${file}`);

const scopeUrl = (file) => new URL(file, self.registration.scope).href;

async function store(cache, url, request = url) {
  const response = await fetch(request, { cache: "reload" });
  if (!response.ok) throw new Error(`HTTP ${response.status} für ${url}`);
  await cache.put(url, response);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(APP_CACHE).then((cache) =>
      Promise.all([
        // Mit ?v= liefert auch der Zwischenspeicher des Servers nichts Altes
        ...APP_FILES.map(scopeUrl).map((url) =>
          store(cache, url, `${url}?v=${VERSION}`),
        ),
        ...FIREBASE_FILES.map((url) => store(cache, url)),
      ]),
    ),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const outdated = (await caches.keys()).filter(
        (key) =>
          /^fc-(app|sounds)-/.test(key) &&
          key !== APP_CACHE &&
          key !== SOUND_CACHE,
      );
      await Promise.all(outdated.map((key) => caches.delete(key)));
      await self.clients.claim();
    })(),
  );
});

// Lädt fehlende Ansagen nach und nach, damit sie den Start nicht bremsen
async function cacheSounds() {
  const cache = await caches.open(SOUND_CACHE);
  const stored = new Set((await cache.keys()).map((request) => request.url));
  const missing = SOUND_FILES.map(scopeUrl).filter((url) => !stored.has(url));
  while (missing.length > 0) {
    await Promise.all(missing.splice(0, 6).map((url) => store(cache, url)));
  }
}

self.addEventListener("message", (event) => {
  if (event.data === "version") event.ports[0].postMessage(VERSION);
  if (event.data === "skip-waiting") self.skipWaiting();
  if (event.data === "cache-sounds") {
    // Bricht ab, wenn das Internet weg ist. Der nächste Start macht weiter.
    event.waitUntil(cacheSounds().catch(() => {}));
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  // Teilabrufe (Range) von <audio> kann der Cache nicht beantworten
  if (request.method !== "GET" || request.headers.has("range")) return;

  const url = request.url.split(/[?#]/)[0];
  const isApp =
    FIREBASE_FILES.includes(url) || APP_FILES.map(scopeUrl).includes(url);
  const isStart = url === scopeUrl("index.html");
  const isSound = url.startsWith(scopeUrl("sounds/"));
  // Alles andere (Datenbank, Login, Bilder) geht direkt ins Internet
  if (!isApp && !isStart && !isSound) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(isSound ? SOUND_CACHE : APP_CACHE);
      const stored = await cache.match(isStart ? scopeUrl("./") : url, {
        ignoreVary: true,
      });
      return stored || fetch(request);
    })(),
  );
});
