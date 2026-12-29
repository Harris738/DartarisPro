import { db, auth, ref, onValue, ownEntries } from "./config.js";
import { currentUser, authReady } from "./auth.js";
import { esc, toast } from "./ui.js";
import { pendingEntries, betterRecords } from "./outbox.js";
import { readCache, writeCache } from "./cache.js";

// Meldet abgelehnte oder fehlgeschlagene Abfragen (nicht beim Abmelden)
const loadFailed = (error) => {
  console.error("Laden fehlgeschlagen:", error);
  if (auth.currentUser) {
    toast("Deine Daten konnten nicht geladen werden.", "error");
  }
};

// Matches vor Version 2 haben überworfene Aufnahmen nicht mitgezählt. Sobald es
// neue Matches gibt, zählen für die Gesamtwerte deshalb nur noch diese.
const isOldMatch = (match) => !(match.v >= 2);
function matchesForTotals(matches) {
  const current = matches.filter((m) => !isOldMatch(m));
  return current.length > 0 ? current : matches;
}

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
  return Object.values(all);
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
      // Der Wurfverlauf (log) wird für die Anzeige nicht gebraucht
      const withoutLogs = Object.entries(matches).map(
        ([id, { log, ...match }]) => [id, match],
      );
      writeCache(uid, "matches", Object.fromEntries(withoutLogs));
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
    window.loadProStats();
  }
}
window.addEventListener("outboxchange", renderMatchData);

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
  // 1. Check: Wenn der User zum Setup will, aber ein Spiel läuft -> Arena erzwingen
  if (viewId === "view-counter" && window.hasActiveMatch?.()) {
    viewId = "counter-arena";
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
  if (viewId === "view-stats" && typeof window.loadProStats === "function") {
    window.loadProStats();
  }

  // --- HEADER TITEL LOGIK ---
  const headerTitle = document.getElementById("current-view-title");
  if (headerTitle) {
    const titles = {
      "view-dashboard":
        '<span class="gold-part">FLIGHTCLUB</span><span class="white-part">PRO</span>',
      "view-counter":
        '<span class="gold-part">DART</span><span class="white-part">COUNTER</span>',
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

  if (menuBtn)
    menuBtn.style.display =
      viewId === "view-setup" ||
      viewId === "view-event" ||
      viewId === "counter-arena"
        ? "none"
        : "flex";

  if (backBtn)
    backBtn.style.display =
      viewId === "view-setup" || viewId === "view-event" ? "flex" : "none";

  if (abortBtn)
    abortBtn.style.display = viewId === "counter-arena" ? "flex" : "none";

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
  } else {
    window.showView("view-dashboard");
  }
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

window.loadProStats = () => {
  if (!currentUser) return;

  // 1. Bestes Leg
  const { bestLeg501, bestLeg301 } = currentProfile();
  document.getElementById("stat-best-leg").innerText =
    `${bestLeg501 || "--"} / ${bestLeg301 || "--"}`;

  // 2. Aktueller Dashboard-Average für den Trend-Vergleich
  const currentGlobalAvg =
    parseFloat(document.getElementById("dash-avg").innerText) || 0;

  // 3. Match-Historie
  const historyContainer = document.getElementById("stats-history-container");
  const myStats = allMatches().sort((a, b) => b.createdAt - a.createdAt);
  if (myStats.length === 0) {
    const text = matches
      ? "Noch keine Spiele aufgezeichnet."
      : "Noch keine Daten auf diesem Gerät.";
    historyContainer.innerHTML = `<p style='opacity:0.5; text-align:center;'>${text}</p>`;
    return;
  }

  // Berechnung der Highlights (Checkout-Darts Durchschnitt)
  let totalCheckoutDarts = 0;
  let checkoutCount = 0;

  matchesForTotals(myStats).forEach((s) => {
    if (s.checkoutDart) {
      totalCheckoutDarts += s.checkoutDart;
      checkoutCount++;
    }
  });

  const avgCOEl = document.getElementById("stat-avg-checkout");
  if (avgCOEl) {
    avgCOEl.innerText =
      checkoutCount > 0
        ? (totalCheckoutDarts / checkoutCount).toFixed(1)
        : "--";
  }

  // Liste rendern
  historyContainer.innerHTML = "";
  myStats.slice(0, 10).forEach((match) => {
    const date = new Date(match.createdAt).toLocaleDateString("de-DE");

    // Dynamischer Trend-Vergleich mit dem Dashboard-Average
    const isBetter = match.finalAvg >= currentGlobalAvg;
    const trendIcon = isBetter ? "📈" : "📉";
    const trendColor = isBetter ? "var(--qualify-green)" : "var(--danger)";

    // Badge für GEWONNEN / VERLOREN in eigener Reihe (nur wenn mehrere Spieler beteiligt waren)
    let resultBadge = "";
    if (
      match.players &&
      match.players.length > 1 &&
      typeof match.won === "boolean"
    ) {
      const badgeText = match.won ? "GEWONNEN" : "VERLOREN";
      const badgeColor = match.won ? "var(--qualify-green)" : "var(--danger)";
      const badgeBg = match.won
        ? "rgba(46, 204, 113, 0.15)"
        : "rgba(231, 76, 60, 0.15)";
      resultBadge = `
        <div style="margin-top:4px;">
          <span style="display:inline-block; padding:2px 7px; border-radius:6px; font-size:0.62rem; font-weight:900; letter-spacing:0.5px; color:${badgeColor}; background:${badgeBg}; border:1px solid ${badgeColor};">${badgeText}</span>
        </div>
      `;
    }

    const bestLegVal = match.bestLeg || match.dartsUsed || "?";
    const avgVal =
      typeof match.finalAvg === "number" ? match.finalAvg.toFixed(2) : "--";
    const f9Val =
      typeof match.first9Avg === "number" && match.first9Avg > 0
        ? match.first9Avg.toFixed(2)
        : "--";

    const item = document.createElement("div");
    item.className = "tournament-item";
    item.innerHTML = `
      <div style="flex:1;">
        <div style="font-weight:bold; color:#fff; font-size:0.9rem;">
          ${esc(match.name)} <span style="opacity:0.55; font-weight:normal; font-size:0.75rem;">(${date})</span>
        </div>
        ${resultBadge}
        <div style="font-size:0.7rem; color:var(--gold); margin-top:4px;">
          AVG: ${avgVal}${isOldMatch(match) ? "*" : ""} | 1st 9: ${f9Val} | Bestes Leg: ${bestLegVal} Darts
        </div>
        ${match.waiting ? '<div class="stats-note" style="text-align:left; margin-top:4px;">⏳ Wird übertragen, sobald du online bist</div>' : ""}
      </div>
      <div class="tile-arrow" style="opacity:1; color: ${trendColor}; font-size: 1.2rem;">
        ${trendIcon}
      </div>
    `;
    historyContainer.appendChild(item);
  });

  if (myStats.slice(0, 10).some(isOldMatch)) {
    const note = document.createElement("p");
    note.className = "stats-note";
    note.textContent =
      "* Alte Berechnung ohne überworfene Aufnahmen. Zählt nicht mehr zum Gesamt-Average, sobald neue Matches da sind.";
    historyContainer.appendChild(note);
  }
};

// Falls der Login schneller war als das Laden dieser Datei: Ansicht jetzt zeigen
if (authReady) {
  window.showView(currentUser ? "view-dashboard" : "view-login");
  window.initDashboard();
}
