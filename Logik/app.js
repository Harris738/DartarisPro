import { db, auth, ref, onValue, ownEntries } from "./config.js";
import { currentUser, authReady } from "./auth.js";
import { esc, toast } from "./ui.js";
import { pendingEntries, betterRecords } from "./outbox.js";
import { readCache, writeCache } from "./cache.js";
import { matchesForTotals } from "./stats.js";
import { openStats, updateStats } from "./stats-view.js";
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

  onValue(
    ref(db, "users/" + uid),
    (snap) => {
      profile = snap.val() || {};
      writeCache(uid, "profile", profile);
      renderMatchData();
    },
    loadFailed,
  );

  onValue(
    ownEntries("user_stats", uid),
    (snap) => {
      matches = snap.val() || {};
      const forCache = Object.entries(matches)
        .sort(([, a], [, b]) => b.createdAt - a.createdAt)
        .map(([id, { log, ...match }], i) => [
          id,
          log && i < CACHED_LOGS ? { ...match, log } : match,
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
  document.getElementById("dash-best").innerText =
    currentProfile().highFinish || "--";

  const averages = matchesForTotals(allMatches())
    .map((match) => match.finalAvg)
    .filter(Boolean);
  const total = averages.reduce((sum, avg) => sum + avg, 0);
  document.getElementById("dash-avg").innerText =
    averages.length > 0 ? (total / averages.length).toFixed(2) : "--";

  if (document.getElementById("view-stats").classList.contains("active")) {
    updateStats(statsData());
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
  document.getElementById("dash-wins").innerText = sorted.length;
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
          ${esc(event.mode.toUpperCase())} • ${event.players.length} SPIELER
        </div>
      </div>
      <button class="btn-delete" onclick="window.deleteEvent('${id}')">LÖSCHEN</button>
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

  // Match läuft nur weiter, solange die Arena sichtbar ist
  if (viewId === "counter-arena") window.resumeMatch?.();
  else window.pauseMatch?.();

  if (viewId !== "view-profile") {
    document.getElementById("profile-msg").innerText = "";
    const uploadStatus = document.getElementById("upload-status");
    uploadStatus.innerText = "Bild zum Ändern antippen";
    uploadStatus.style.color = "var(--gold)";
  }

  // --- DATEN FÜR STATISTIK LADEN ---
  if (viewId === "view-stats" && currentUser) openStats(statsData());

  if (viewId === "view-training") openTraining();
  if (viewId === "view-cricket") openCricket();

  // --- HEADER TITEL LOGIK ---
  const headerTitle = document.getElementById("current-view-title");
  if (headerTitle) {
    const titles = {
      "view-dashboard":
        '<span class="gold-part">FLIGHTCLUB</span><span class="white-part">PRO</span>',
      "view-counter":
        '<span class="gold-part">DART</span><span class="white-part">COUNTER</span>',
      "view-games":
        '<span class="gold-part">NEUES</span><span class="white-part">SPIEL</span>',
      "view-cricket":
        '<span class="gold-part">DART</span><span class="white-part">CRICKET</span>',
      "view-training":
        '<span class="gold-part">DART</span><span class="white-part">TRAINING</span>',
      "view-creator":
        '<span class="gold-part">EVENT</span><span class="white-part">MANAGER</span>',
      "view-profile":
        '<span class="gold-part">MEIN</span><span class="white-part">PROFIL</span>',
      "view-event":
        '<span class="gold-part">LIVE</span><span class="white-part">TURNIER</span>',
      "counter-arena":
        '<span class="gold-part">DART</span><span class="white-part">ARENA</span>',
      "view-stats":
        '<span class="gold-part">PRO</span><span class="white-part">STATS</span>',
    };
    headerTitle.innerHTML = titles[viewId] || "FLIGHTCLUB PRO";
  }

  // --- BUTTON LOGIK ---
  const menuBtn = document.getElementById("menu-toggle");
  const backBtn = document.getElementById("header-back-btn");
  const abortBtn = document.getElementById("abort-btn");

  const hasBack = ["view-setup", "view-event", "view-counter"].includes(viewId);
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

window.goBack = () => {
  const activeView = document.querySelector(".view.active");
  if (!activeView) return;
  if (activeView.id === "view-setup" || activeView.id === "view-event") {
    window.showView("view-creator");
  } else if (activeView.id === "view-counter") {
    window.showView("view-games");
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
