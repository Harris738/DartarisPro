import { db, auth, ref, onValue, ownEntries } from "./config.js";
import { currentUser, authReady } from "./auth.js";
import { esc, toast } from "./ui.js";
import { pendingEntries, betterRecords } from "./outbox.js";
import { readCache, writeCache } from "./cache.js";
import { matchesForTotals } from "./stats.js";
import { openStats, updateStats } from "./stats-view.js";
import {
  startFriends,
  updateOwnProfile,
  openFriends,
  openFriend,
} from "./friends.js";
import { startBoard, openBoard } from "./board.js";
import { renderProfile } from "./profile-view.js";
import { openSettings, openAccount } from "./account.js";
import { hasActiveTraining, openTraining } from "./training-view.js";
import {
  hasActiveCricket,
  openCricket,
  abortCricket,
} from "./cricket-view.js";

// Meldet abgelehnte oder fehlgeschlagene Abfragen (nicht beim Abmelden)
const loadFailed = (error) => {
  console.error("Laden fehlgeschlagen:", error);
  if (auth.currentUser) {
    toast("Deine Daten konnten nicht geladen werden.", "error");
  }
};

// So viele Matches behalten auf dem Gerät ihren Wurfverlauf. Ältere zeigen ohne
// Internet nur die Gesamtwerte, damit der Speicher für laufende Matches reicht.
const CACHED_LOGS = 500;

// --- DATEN DES NUTZERS ---
// Zuerst der letzte Stand vom Gerät, danach laufend aktuell aus Firebase.
// null heißt: noch nichts geladen.
let profile = null;
let matches = null;
let events = null;
// Stammen Profil und Matches schon aus Firebase? Nur dann an Freunde weitergeben
const isFresh = { profile: false, matches: false };

// Gespeicherte und noch nicht übertragene Matches (waiting) zusammen
function allMatches() {
  const all = { ...matches };
  Object.entries(pendingEntries(currentUser.uid)).forEach(([id, entry]) => {
    if (entry.stats) all[id] = { ...entry.stats, waiting: true };
  });
  return Object.entries(all).map(([id, match]) => ({ ...match, id }));
}

// Profil mit den Rekorden, die noch nicht übertragen sind
const currentProfile = () =>
  Object.values(pendingEntries(currentUser.uid)).reduce(
    (merged, entry) => ({ ...merged, ...betterRecords(merged, entry.records) }),
    profile || {},
  );

// --- DASHBOARD INITIALISIERUNG ---
// Diese Funktion wird von auth.js aufgerufen, sobald der User eingeloggt ist
window.initDashboard = () => {
  if (!currentUser) return;
  const { uid } = currentUser;

  profile = readCache(uid, "profile");
  matches = readCache(uid, "matches");
  events = readCache(uid, "events");
  renderMatchData();
  if (events) renderEvents();
  startFriends(uid);
  startBoard(uid);

  onValue(
    ref(db, "users/" + uid),
    (snap) => {
      profile = snap.val() || {};
      isFresh.profile = true;
      writeCache(uid, "profile", profile);
      renderMatchData();
    },
    loadFailed,
  );

  onValue(
    ownEntries("user_stats", uid),
    (snap) => {
      matches = snap.val() || {};
      isFresh.matches = true;
      const forCache = Object.entries(matches)
        .sort(([, a], [, b]) => b.createdAt - a.createdAt)
        .map(([id, { log, boardDarts, ...match }], i) => [
          id,
          i < CACHED_LOGS
            ? { ...match, ...(log && { log }), ...(boardDarts && { boardDarts }) }
            : match,
        ]);
      writeCache(uid, "matches", Object.fromEntries(forCache));
      renderMatchData();
    },
    loadFailed,
  );

  onValue(
    ownEntries("all_events", uid),
    (snap) => {
      // Nur was die Liste zeigt, der Spielplan wird beim Öffnen geladen
      const list = Object.entries(snap.val() || {}).map(
        ([id, { name, mode, players, createdAt }]) => [
          id,
          { name, mode, players: players || [], createdAt },
        ],
      );
      events = Object.fromEntries(list);
      writeCache(uid, "events", events);
      renderEvents();
    },
    loadFailed,
  );
};

// Alles, was von Matches und Rekorden abhängt
function renderMatchData() {
  if (!currentUser) return;
  const averages = matchesForTotals(allMatches())
    .map((match) => match.finalAvg)
    .filter(Boolean);
  const total = averages.reduce((sum, avg) => sum + avg, 0);
  document.getElementById("dash-avg").innerText =
    averages.length > 0
      ? (total / averages.length).toFixed(2).replace(".", ",")
      : "–";

  if (isFresh.profile && isFresh.matches) {
    const name = profile.username || currentUser.displayName || "Spieler";
    updateOwnProfile({
      name: name.slice(0, 60),
      photo: profile.photo || currentUser.photoURL || null,
      avg: averages.length
        ? Math.round((total / averages.length) * 100) / 100
        : null,
    });
  }

  if (document.getElementById("view-stats").classList.contains("active")) {
    updateStats(statsData());
  }
  if (document.getElementById("view-profile").classList.contains("active")) {
    renderProfile(statsData());
  }
}
window.addEventListener("outboxchange", renderMatchData);

const statsData = () => ({
  matches: allMatches(),
  profile: currentProfile(),
  loaded: matches !== null,
});

// Turniere auf dem Dashboard und im Event-Manager
function renderEvents() {
  const list = document.getElementById("tournament-list");
  const sorted = Object.entries(events).sort(
    ([, a], [, b]) => b.createdAt - a.createdAt,
  );
  document.getElementById("dash-tournament-count").innerText =
    sorted.length === 0
      ? "Erstes Event anlegen"
      : `${sorted.length} ${sorted.length === 1 ? "Event" : "Events"}`;
  document.getElementById("stat-total-events").innerText = sorted.length;

  if (sorted.length === 0) {
    list.innerHTML =
      "<p style='opacity:0.5; text-align:center;'>Keine Events gefunden.</p>";
    return;
  }

  list.innerHTML = "";
  sorted.forEach(([id, event]) => {
    const item = document.createElement("div");
    item.className = "tournament-item";
    item.innerHTML = `
      <div onclick="window.openEvent('${id}')" style="cursor:pointer; flex:1;">
        <div style="font-weight:bold; font-size:1rem; color:#fff;">${esc(event.name)}</div>
        <div style="font-size:0.65rem; color:var(--gold); margin-top:4px;">
          ${esc(event.mode.toUpperCase())} • ${event.players.length} Spieler
        </div>
      </div>
      <button class="btn-delete" onclick="window.deleteEvent('${id}')">Löschen</button>
    `;
    list.appendChild(item);
  });
}

// --- NAVIGATION & SIDEBAR ---

window.toggleSidebar = function () {
  const sidebar = document.getElementById("sidebar");
  const overlay = document.getElementById("sidebar-overlay");
  if (sidebar) {
    sidebar.classList.toggle("active");
    overlay.classList.toggle("active");
  }
};

window.showView = function (viewId) {
  // 1. Check: Wenn der User spielen will, aber schon etwas läuft -> dort weiter
  if (viewId === "view-games" || viewId === "view-counter") {
    if (window.hasActiveMatch?.()) viewId = "counter-arena";
    else if (hasActiveCricket()) viewId = "view-cricket";
    else if (hasActiveTraining()) viewId = "view-training";
  }

  // 2. Alle Standard-Views verstecken
  const views = document.querySelectorAll(".view");
  views.forEach((v) => {
    v.classList.remove("active");
    v.style.display = "none";
  });

  // 3. SPEZIELL: Dart-Arena und Setup explizit verstecken
  const arena = document.getElementById("counter-arena");
  const setup = document.getElementById("view-setup");
  if (arena) arena.style.display = "none";
  if (setup) setup.style.display = "none";

  // 4. Ziel-View anzeigen
  const target = document.getElementById(viewId);
  if (target) {
    target.classList.add("active");
    if (viewId === "counter-arena") {
      target.style.display = "flex";
    } else {
      target.style.display = "block";
    }
  }

  if (!hasStarted) {
    hasStarted = true;
    refreshScreenHeight();
  }

  // Match läuft nur weiter, solange die Arena sichtbar ist
  if (viewId === "counter-arena") window.resumeMatch?.();
  else window.pauseMatch?.();

  // --- DATEN FÜR STATISTIK LADEN ---
  if (viewId === "view-stats" && currentUser) openStats(statsData());

  if (viewId === "view-profile" && currentUser) renderProfile(statsData());
  if (viewId === "view-settings" && currentUser) openSettings();
  if (viewId === "view-account" && currentUser) openAccount();
  if (viewId === "view-training") openTraining();
  if (viewId === "view-cricket") openCricket();
  if (viewId === "view-friends") openFriends();
  if (viewId === "view-board") openBoard();
  if (viewId === "view-friend") openFriend();

  // --- HEADER TITEL LOGIK ---
  const headerTitle = document.getElementById("current-view-title");
  if (headerTitle) {
    const titles = {
      "view-dashboard":
        '<span class="gold-part">Dartaris</span><span class="white-part">Pro</span>',
      "view-counter":
        '<span class="gold-part">Dart</span><span class="white-part">Counter</span>',
      "view-games":
        '<span class="gold-part">Neues</span><span class="white-part">Spiel</span>',
      "view-cricket":
        '<span class="gold-part">Dart</span><span class="white-part">Cricket</span>',
      "view-training":
        '<span class="gold-part">Dart</span><span class="white-part">Training</span>',
      "view-creator":
        '<span class="gold-part">Event</span><span class="white-part">Manager</span>',
      "view-friends":
        '<span class="gold-part">Meine</span><span class="white-part">Freunde</span>',
      "view-friend":
        '<span class="gold-part">Meine</span><span class="white-part">Freunde</span>',
      "view-board":
        '<span class="gold-part">Mein</span><span class="white-part">Board</span>',
      "view-profile":
        '<span class="gold-part">Mein</span><span class="white-part">Profil</span>',
      "view-settings": '<span class="gold-part">Einstellungen</span>',
      "view-account":
        '<span class="gold-part">Mein</span><span class="white-part">Konto</span>',
      "view-event":
        '<span class="gold-part">Live</span><span class="white-part">Turnier</span>',
      "counter-arena":
        '<span class="gold-part">Dart</span><span class="white-part">Arena</span>',
      "view-stats":
        '<span class="gold-part">Pro</span><span class="white-part">Stats</span>',
    };
    headerTitle.innerHTML = titles[viewId] || "Dartaris Pro";
  }

  // --- BUTTON LOGIK ---
  const menuBtn = document.getElementById("menu-toggle");
  const backBtn = document.getElementById("header-back-btn");
  const abortBtn = document.getElementById("abort-btn");

  const hasBack = [
    "view-setup",
    "view-event",
    "view-counter",
    "view-friend",
    "view-account",
  ].includes(viewId);
  const isPlaying = [
    "counter-arena",
    "view-training",
    "view-cricket",
  ].includes(viewId);
  if (menuBtn) menuBtn.style.display = hasBack || isPlaying ? "none" : "flex";
  if (backBtn) backBtn.style.display = hasBack ? "flex" : "none";
  if (abortBtn) abortBtn.style.display = isPlaying ? "flex" : "none";

  // --- SIDEBAR RESET ---
  const sidebar = document.getElementById("sidebar");
  const overlay = document.getElementById("sidebar-overlay");
  if (sidebar) sidebar.classList.remove("active");
  if (overlay) overlay.classList.remove("active");
};

// --- BILDSCHIRMHÖHE AUF DEM IPHONE ---
// iOS meldet installierten Apps manchmal eine Höhe ohne die Leiste der Uhrzeit.
// Eine kurz zu hohe Seite, die sich bewegt, bringt es zum Neurechnen. Das läuft
// nur einmal nach dem Start und einmal nach jeder Tastatur, denn bei jedem
// Seitenwechsel kann das Bild flackern.
const KEYBOARD_MS = 400; // so lange braucht die Tastatur zum Schließen
let hasStarted = false;
let hadKeyboard = false;
let keyboardTimeout = null;

function refreshScreenHeight() {
  if (!navigator.standalone || window.innerWidth !== screen.width) return;
  const missing = screen.height - window.innerHeight;
  // Mehr fehlt nur bei offener Tastatur
  if (missing <= 0 || missing > 100) return;
  const { style } = document.body;
  const position = window.scrollY;
  style.minHeight = `${screen.height + 1}px`;
  window.scrollTo(0, position > 0 ? position - 1 : 1);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      style.minHeight = "";
      window.scrollTo(0, position);
    }),
  );
}

const isTextField = (element) =>
  !!element?.matches?.(
    'textarea, input:not([readonly], [type="range"], [type="file"], [type="checkbox"], [type="radio"])',
  );

function keyboardChanged() {
  clearTimeout(keyboardTimeout);
  keyboardTimeout = setTimeout(() => {
    if (!hadKeyboard || isTextField(document.activeElement)) return;
    hadKeyboard = false;
    refreshScreenHeight();
  }, KEYBOARD_MS);
}

document.addEventListener("focusin", ({ target }) => {
  if (isTextField(target)) hadKeyboard = true;
});
document.addEventListener("focusout", keyboardChanged);
// Verschwindet ein Fenster mit Eingabefeld, meldet der Browser kein focusout
window.visualViewport?.addEventListener("resize", keyboardChanged);

// --- SEITE FESTHALTEN ---
// Passt der Inhalt auf den Bildschirm, darf Wischen die Seite nicht bewegen (das
// iPhone federt sonst nach). Bereiche mit eigenem Scrollen und Schieberegler
// bleiben beweglich.
function canScroll(element) {
  if (element.closest?.('input[type="range"]')) return true;
  for (let el = element; el && el !== document.body; el = el.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(el);
    const scrolls = (value) => value === "auto" || value === "scroll";
    if (scrolls(overflowY) && el.scrollHeight > el.clientHeight) return true;
    if (scrolls(overflowX) && el.scrollWidth > el.clientWidth) return true;
  }
  // Offene Tastatur oder Zoom: Der sichtbare Teil ist kleiner als die Seite
  const visible = window.visualViewport?.height ?? window.innerHeight;
  return document.documentElement.scrollHeight > Math.ceil(visible) + 1;
}

document.addEventListener(
  "touchmove",
  (event) => {
    if (event.cancelable && !canScroll(event.target)) event.preventDefault();
  },
  { passive: false },
);

window.goBack = () => {
  const activeView = document.querySelector(".view.active");
  if (!activeView) return;
  if (activeView.id === "view-setup" || activeView.id === "view-event") {
    window.showView("view-creator");
  } else if (activeView.id === "view-counter") {
    window.leaveSetup();
  } else if (activeView.id === "view-friend") {
    window.showView("view-friends");
  } else if (activeView.id === "view-account") {
    window.showView("view-settings");
  } else {
    window.showView("view-dashboard");
  }
};

// Knopf oben links während eines Spiels
window.abortGame = () => {
  const activeView = document.querySelector(".view.active")?.id;
  if (activeView === "view-training") window.abortTraining();
  else if (activeView === "view-cricket") abortCricket();
  else window.resetDartGame();
};

// --- DASHBOARD NAVIGATION ---
document.addEventListener("DOMContentLoaded", () => {
  const tournamentTile = document.getElementById("btn-dashboard-tournaments");
  if (tournamentTile) {
    tournamentTile.addEventListener("click", () => {
      window.showView("view-creator");
      console.log("Navigation: Dashboard -> Event Manager");
    });
  }
});

// Falls der Login schneller war als das Laden dieser Datei: Ansicht jetzt zeigen
if (authReady) {
  window.showView(currentUser ? "view-dashboard" : "view-login");
  window.initDashboard();
}
