import { db, auth, ref, onValue } from "./config.js";
import { currentUser } from "./auth.js";
import { DEFAULT_AVATAR, esc, toast, askConfirm } from "./ui.js";
import {
  applyVisit,
  replayGame,
  undoVisit,
  isBust,
  isPossibleScore,
  minFinishDarts,
  dartsVisit,
  maxMissedDoubles,
  matchAverage,
  first9Average,
  encodeLog,
  decodeLog,
} from "./game.js";
import {
  applyVisit121,
  replayGame121,
  withoutOpenAttempt,
  attemptStats,
  winner121,
} from "./game121.js";
import {
  settings121,
  roundText,
  cardFooter,
  roundsLabel,
  summary121,
} from "./game121-view.js";
import {
  START_27,
  applyVisit27,
  replayGame27,
  playerStats27,
  winner27,
  doubleValue,
  nextField,
} from "./bob27.js";
import {
  settings27,
  roundText27,
  cardFooter27,
  inputPanel27,
  modeLabel27,
  signed,
  summary27,
} from "./bob27-view.js";
import {
  CRICKET_MPR,
  DARTBOT_LEVELS,
  DARTS_PER_LEG_170,
  throwBotVisit,
} from "./bot.js";
import {
  unlockAudioContext,
  startAudioKeepAlive,
  stopAudioKeepAlive,
  stopCaller,
  enqueueCaller,
} from "./caller.js";
import {
  initDartInput,
  isDartInput,
  setDartInput,
  defaultInput,
  setDartPadLocked,
  clearDarts,
  commitDarts,
  undoDarts,
  savedInput,
  pauseBoard,
  removeDart,
  readDarts,
  shownDarts,
  mustPull,
} from "./dart-input.js";
import { parseDart } from "./board-input.js";
import { countsEachDart } from "./board.js";
import { queueMatch } from "./outbox.js";
import { encodeBoardDarts } from "./board-stats.js";
import { isOnline, onConnectionChange } from "./online.js";
import {
  startOnline,
  sendInvite,
  checkInvites,
  openLink,
  syncLog,
  shareThrow,
  watchThrow,
  endLink,
} from "./online-match.js";
import { trainingStatus, hasActiveTraining } from "./training-view.js";
import {
  cricketStatus,
  startCricket,
  hasActiveCricket,
} from "./cricket-view.js";
import { tournamentResult } from "./tournament.js";
import { replayMatch, wonLegDarts } from "./stats.js";
import { readCache, cachedPhoto } from "./cache.js";
import { t, decimal, decimalText } from "./i18n.js";

// ---Variablen für das Dart-Spiel---
let dartGame = null;
let pendingScore = null; // wartet auf Antwort im Checkout-Fenster
let pendingVisit = null; // wartet auf die Zahl der Fehlversuche auf Doppel
let selectedPlayers = [];
let editingPlayerIndex = null;
let currentUserData = null;
let matchEnded = false;

// --- SETUP-EINSTELLUNGEN ---
let setupGame = "x01"; // "x01", "170", "121", "bob27", "cricket", "tournament" oder "online", alle auf einer Seite
let onlineFriend = null; // { uid, name }, für ein Match von zwei Geräten
// Turnierspiel im Setup: { eventId, eventName, path, p1, p2 } und die Auswahl
let tournamentMatch = null;
let tournamentStarter = "p1"; // wer anwirft
let tournamentSelf = null; // "p1", "p2" oder null, wenn andere spielen
let selectedLengthMode = "firstto"; // "firstto" oder "bestof"
let selectedLengthUnit = "legs"; // "legs" oder "sets"
let selectedLegsCount = 3;
let selectedOutMode = "double"; // "double" oder "single"

let dartBotEnabled = false;
let dartBotLevel = 5;
let botTurnTimeout = null;

function isCheckableFinish(score) {
  return minFinishDarts(score, dartGame.outMode) !== null;
}

function scoreCall(points, isBust) {
  if (isBust) return { file: "no_score.mp3", fallbackText: "No score." };
  return {
    file: `${points}.mp3`,
    fallbackText: points === 180 ? "One hundred and eighty!" : `${points}.`,
  };
}

// name: "leg", "set" oder "match"
const gameShotCall = (name) => ({
  file: `game_shot_${name}.mp3`,
  fallbackText: `Game shot, and the ${name}!`,
});

// Mit dem eigenen Board kommt die Ansage schon, wenn alle Darts erkannt sind.
// earlyCall: Datei der Ansage zu den Darts, die gerade stecken
let earlyCall = null;

function announceEarly(visit) {
  // An einer Kopie ausprobieren, was die Aufnahme bewirkt
  const game = replay(dartGame.config, dartGame.log);
  let call = scoreCall(visit.s, !!visit.b);
  if (is121(game)) {
    if (applyVisit121(game, visit) === "check") {
      call = gameShotCall(game.finished ? "match" : "leg");
    }
  } else {
    const result = applyVisit(game, visit);
    if (["leg", "set", "match"].includes(result)) call = gameShotCall(result);
  }
  if (call.file === earlyCall) return;
  earlyCall = call.file; // nach einer Korrektur wird neu angesagt
  enqueueCaller([call], true);
}

// more: was danach kommt. heard: schon angesagt, dann fehlt nur noch der Rest
function announceVisit(call, more, heard, afterDone = null) {
  const isHeard = heard === call.file;
  enqueueCaller(isHeard ? more : [call, ...more], !isHeard, afterDone);
}

function announceScoreAndNext(points, isBust, nextPlayer, afterDone, heard) {
  announceVisit(
    scoreCall(points, isBust),
    nextPlayer ? requireCalls(nextPlayer) : [],
    heard,
    afterDone,
  );
}

function requireCalls(player) {
  if (!isCheckableFinish(player.score)) return [];
  return [
    { delayMs: 250 },
    { file: "you_require.mp3", fallbackText: "You require" },
    { file: `${player.score}.mp3`, fallbackText: `${player.score}.` },
  ];
}

// Öffnet das Setup für X01, 170, 121, Bob's 27, Cricket oder ein Turnierspiel
window.openSetup = (game) => {
  setupGame = game;
  const isCricket = game === "cricket";
  document
    .getElementById("counter-setup")
    .classList.toggle("is-cricket", isCricket);
  document
    .getElementById("counter-setup")
    .classList.toggle("is-tournament", game === "tournament");
  document
    .getElementById("counter-setup")
    .classList.toggle("is-170", game === "170");
  document
    .getElementById("counter-setup")
    .classList.toggle("is-121", game === "121");
  document
    .getElementById("counter-setup")
    .classList.toggle("is-27", game === "bob27");
  document
    .getElementById("counter-setup")
    .classList.toggle("is-online", game === "online");
  document.getElementById("setup-start-btn").innerText =
    game === "online" ? t("Einladung senden") : t("Spiel starten");
  document.getElementById("setup-title").innerText = {
    x01: t("Match-Setup"),
    170: t("170-Setup"),
    121: t("121-Setup"),
    bob27: t("Bob's 27-Setup"),
    cricket: t("Cricket-Setup"),
    tournament: t("Turnierspiel"),
    online: t("Match gegen {0}", onlineFriend?.name),
  }[game];
  document.getElementById("setup-settings-label").innerText =
    isCricket || game === "170" ? t("Legs zum Sieg") : t("Spieleinstellungen");
  // Ohne DartBot sind 4 Spieler möglich, die können schon ausgewählt sein
  if (selectedPlayers.length > getMaxHumanPlayers()) {
    window.toggleDartBot(false);
  }
  // Diese Spiele erlauben auch eine gerade Zahl, Best of nicht
  if (!["cricket", "170", "121", "bob27"].includes(game))
    window.setLengthMode(selectedLengthMode);
  updateDartBotUI();
  renderPlayerChips();
  window.showView("view-counter");
};

const isGameRunning = () =>
  window.hasActiveMatch() || hasActiveCricket() || hasActiveTraining();

// Von der Freunde-Seite aus
window.openOnlineSetup = (friend) => {
  if (isGameRunning()) {
    toast(t("Beende zuerst dein laufendes Spiel."), "error");
    return;
  }
  onlineFriend = friend;
  window.openSetup("online");
  window.scrollTo(0, 0);
};

// Vom Spielplan aus. Der Profil-Inhaber wird am Namen erkannt.
window.openTournamentSetup = (match) => {
  if (isGameRunning()) {
    toast(t("Beende zuerst dein laufendes Spiel."), "error");
    return;
  }
  tournamentMatch = match;
  // 701 gibt es nur im normalen X01-Setup
  if (document.getElementById("start-score").value === "701") {
    window.setStartScore(501);
  }
  tournamentStarter = "p1";
  const own = (currentUserData?.name || "").trim().toLowerCase();
  const firstName = (name) => name.trim().toLowerCase().split(/\s+/)[0];
  const isExact = (key) => match[key].trim().toLowerCase() === own;
  const isSimilar = (key) => firstName(match[key]) === firstName(own);
  tournamentSelf =
    ["p1", "p2"].find(isExact) ?? ["p1", "p2"].find(isSimilar) ?? null;
  renderTournamentPanel();
  window.openSetup("tournament");
  window.scrollTo(0, 0);
};

function renderTournamentPanel() {
  const { p1, p2, eventName } = tournamentMatch;
  const button = (group, value, label, active) =>
    `<button type="button" class="fc-pill-btn ${active ? "active" : ""}" data-group="${group}" data-value="${value}">${esc(label)}</button>`;
  document.getElementById("tournament-panel").innerHTML = `
    <div class="tm-event">${esc(eventName)}</div>
    <div class="tm-players">${esc(p1)} <span>${t("gegen")}</span> ${esc(p2)}</div>
    <div class="fc-setting-label">${t("Wer wirft an?")}</div>
    <div class="fc-toggle-row">
      ${button("starter", "p1", p1, tournamentStarter === "p1")}
      ${button("starter", "p2", p2, tournamentStarter === "p2")}
    </div>
    <div class="fc-setting-label">${t("Wer bist du?")}</div>
    <div class="fc-toggle-row tm-self">
      ${button("self", "p1", p1, tournamentSelf === "p1")}
      ${button("self", "p2", p2, tournamentSelf === "p2")}
      ${button("self", "", t("Keiner"), tournamentSelf === null)}
    </div>
    <p class="tm-note">${
      tournamentSelf
        ? t("Zählt auch für deine Statistik.")
        : t("Zählt nur fürs Turnier.")
    }</p>`;
}

document
  .getElementById("tournament-panel")
  .addEventListener("click", (event) => {
    const { group, value } = event.target.closest("button")?.dataset ?? {};
    if (group === "starter") tournamentStarter = value;
    else if (group === "self") tournamentSelf = value || null;
    else return;
    renderTournamentPanel();
  });

function startTournamentMatch() {
  const { p1, p2 } = tournamentMatch;
  // Spieler 0 ist im Counter immer der Profil-Inhaber, falls er mitspielt
  const names = tournamentSelf === "p2" ? [p2, p1] : [p1, p2];
  startMatch({
    ...lengthSettings(),
    players: names.map((name) => ({ name, isBot: false })),
    starter: names.indexOf(tournamentMatch[tournamentStarter]),
    tournament: { ...tournamentMatch, counts: tournamentSelf !== null },
  });
}

// Zurück-Pfeil im Setup
window.leaveSetup = () => {
  if (setupGame === "tournament") {
    window.returnToEvent(tournamentMatch.eventId);
  } else if (setupGame === "online") {
    window.showView("view-friend");
  } else {
    window.showView("view-games");
  }
};

window.toggleDartBot = (forcedState) => {
  const checkbox = document.getElementById("dartbot-toggle");
  const nextState =
    typeof forcedState === "boolean" ? forcedState : !dartBotEnabled;

  if (nextState && !dartBotEnabled && selectedPlayers.length >= 4) {
    if (checkbox) checkbox.checked = false;
    toast(t("Maximal 4 Spieler inklusive DartBot möglich."), "error");
    return;
  }

  dartBotEnabled = nextState;
  if (checkbox) checkbox.checked = dartBotEnabled;

  const menu = document.getElementById("dartbot-menu");
  const panel = document.getElementById("dartbot-panel");
  if (menu) menu.style.display = dartBotEnabled ? "block" : "none";
  if (panel) panel.classList.toggle("is-active", dartBotEnabled);

  updateDartBotUI();
  renderPlayerChips();
};

window.updateDartBotLevel = (val) => {
  dartBotLevel = Math.max(1, Math.min(10, parseInt(val, 10) || 5));
  updateDartBotUI();
  renderPlayerChips();
};

function updateDartBotUI() {
  const cfg = DARTBOT_LEVELS[dartBotLevel];
  const badge = document.getElementById("dartbot-level-badge");
  const avgEl = document.getElementById("dartbot-avg-display");
  const tierEl = document.getElementById("dartbot-tier-label");
  const statusEl = document.getElementById("dartbot-status-text");

  if (badge) badge.innerText = t("Stufe {0}", dartBotLevel);
  // Bei 170 sagt der Average wenig, dort zählen die Darts pro Leg. In Cricket
  // gibt es keinen Average, sondern Treffer pro Aufnahme (MPR).
  const about = (value) => `~${decimalText(value)}`;
  const mpr = about(CRICKET_MPR[dartBotLevel - 1]);
  const legDarts = DARTS_PER_LEG_170[selectedOutMode][dartBotLevel - 1];
  let strength = `~${cfg.avg} Avg`;
  if (setupGame === "170") strength = t("{0} Darts pro Leg", about(legDarts));
  if (setupGame === "cricket") strength = `${mpr} MPR`;
  if (avgEl) {
    avgEl.innerText =
      setupGame === "cricket"
        ? t("Ø {0} Treffer pro Aufnahme", mpr)
        : `Ø ${strength}`;
  }
  if (tierEl) tierEl.innerText = cfg.label;
  if (statusEl) {
    statusEl.innerText = dartBotEnabled
      ? t("Aktiv • Stufe {0} ({1})", dartBotLevel, strength)
      : t("Deaktiviert • Tippen zum Aktivieren");
  }
}

window.setLengthMode = (mode) => {
  selectedLengthMode = mode;
  document
    .getElementById("btn-mode-bestof")
    ?.classList.toggle("active", mode === "bestof");
  document
    .getElementById("btn-mode-firstto")
    ?.classList.toggle("active", mode === "firstto");

  if (mode === "bestof" && selectedLegsCount % 2 === 0) {
    selectedLegsCount += 1;
    updateLegsDisplay();
  }
};

window.setLengthUnit = (unit) => {
  selectedLengthUnit = unit;
  document
    .getElementById("btn-unit-legs")
    ?.classList.toggle("active", unit === "legs");
  document
    .getElementById("btn-unit-sets")
    ?.classList.toggle("active", unit === "sets");
};

window.changeLegsCount = (delta) => {
  // Cricket und 170 kennen nur "Legs zum Sieg"
  const isBestOf =
    setupGame !== "cricket" &&
    setupGame !== "170" &&
    selectedLengthMode === "bestof";
  const step = isBestOf ? delta * 2 : delta;
  let next = selectedLegsCount + step;
  if (next < 1) next = 1;
  if (next > 35) next = 35;
  if (isBestOf && next % 2 === 0) {
    next = delta > 0 ? next + 1 : Math.max(1, next - 1);
  }
  selectedLegsCount = next;
  updateLegsDisplay();
};

function updateLegsDisplay() {
  const el = document.getElementById("legs-count-display");
  if (el) el.innerText = selectedLegsCount;
}

window.setStartScore = (score) => {
  const select = document.getElementById("start-score");
  if (select) select.value = String(score);
  document
    .getElementById("btn-score-301")
    ?.classList.toggle("active", score === 301);
  document
    .getElementById("btn-score-501")
    ?.classList.toggle("active", score === 501);
  document
    .getElementById("btn-score-701")
    ?.classList.toggle("active", score === 701);
};

window.setOutMode = (mode) => {
  selectedOutMode = mode;
  document
    .getElementById("btn-out-single")
    ?.classList.toggle("active", mode === "single");
  document
    .getElementById("btn-out-double")
    ?.classList.toggle("active", mode === "double");
  updateDartBotUI(); // bei 170 hängen die Darts pro Leg davon ab
};

// --- INITIALISIERUNG ---
window.addEventListener("DOMContentLoaded", () => {
  updateDartBotUI();
  renderPlayerChips();
});

// Einmaliger globaler Unlock beim allerersten Tippen auf dem Handy
window.addEventListener("touchstart", () => unlockAudioContext(), {
  once: true,
  passive: true,
});

// Profil im Match-Setup laden
auth.onAuthStateChanged((user) => {
  if (user) {
    currentUserData = {
      name:
        readCache(user.uid, "profile")?.username ||
        user.displayName ||
        t("Mein Profil"),
      photoURL: cachedPhoto(user.uid) || DEFAULT_AVATAR,
    };
    updateHostData(); // sofort, denn offline antwortet die Datenbank nicht
    restoreMatch(user.uid);
    startOnline(user.uid, onlineGame);
    if (onlineInfo()) openLink(onlineInfo());

    onValue(ref(db, `users/${user.uid}/photo`), (snapshot) => {
      const photoData = snapshot.val();
      if (photoData) {
        currentUserData.photoURL = photoData;
      } else {
        currentUserData.photoURL = DEFAULT_AVATAR;
      }
      updateHostData();
    });

    onValue(ref(db, `users/${user.uid}/username`), (snap) => {
      if (snap.exists()) {
        currentUserData.name = snap.val();
        updateHostData();
      }
    });
  } else {
    currentUserData = null;
    selectedPlayers = [];
    renderPlayerChips();
  }
});

function updateHostData() {
  if (currentUserData) {
    if (selectedPlayers.length === 0) {
      selectedPlayers.push(currentUserData.name);
    } else {
      selectedPlayers[0] = currentUserData.name;
    }
  }
  renderPlayerChips();
}

// 121 und Bob's 27 kann der DartBot nicht
const isBotInSetup = () =>
  dartBotEnabled && ["x01", "170", "cricket"].includes(setupGame);

function getMaxHumanPlayers() {
  return isBotInSetup() ? 3 : 4;
}

window.triggerAddPlayer = () => {
  if (selectedPlayers.length >= getMaxHumanPlayers()) return;
  editingPlayerIndex = null;
  openNamePrompt(t("Spieler hinzufügen"), "");
};

function openNamePrompt(title, nameValue) {
  const overlay = document.getElementById("player-name-prompt");
  document.getElementById("prompt-title").innerText = title;
  const input = document.getElementById("prompt-name-input");
  input.value = nameValue;
  overlay.style.display = "flex";
  setTimeout(() => input.focus(), 100);
}

window.triggerEditPlayer = (index) => {
  editingPlayerIndex = index;
  openNamePrompt(t("Name ändern"), selectedPlayers[index]);
};

window.closeNamePrompt = () => {
  document.getElementById("player-name-prompt").style.display = "none";
};

window.handlePromptConfirm = () => {
  const nameInput = document.getElementById("prompt-name-input");
  const name = nameInput.value.trim();

  if (name === "") return;

  if (editingPlayerIndex === null) {
    selectedPlayers.push(name);
  } else {
    selectedPlayers[editingPlayerIndex] = name;
  }

  closeNamePrompt();
  renderPlayerChips();
};

function renderPlayerChips() {
  const container = document.getElementById("player-chips-container");
  if (!container) return;

  const existingChips = container.querySelectorAll(
    ".player-chip:not(.add-starter)",
  );
  existingChips.forEach((c) => c.remove());

  const plusStarter = document.getElementById("add-player-starter");

  const isOnlineSetup = setupGame === "online";
  const names = isOnlineSetup ? selectedPlayers.slice(0, 1) : selectedPlayers;
  names.forEach((name, index) => {
    const chip = document.createElement("div");
    chip.className = "player-chip";

    if (index === 0 && currentUserData) {
      chip.classList.add("host-user");
      chip.innerHTML = `
        <div class="chip-avatar host-avatar" onclick="triggerEditPlayer(${index})">
          ${
            currentUserData.photoURL
              ? `<img src="${esc(currentUserData.photoURL)}" class="avatar-img" style="width:100%; height:100%; border-radius:50%; object-fit:cover;">`
              : `<span class="avatar-initial">${esc(name.charAt(0).toUpperCase())}</span>`
          }
          <div class="profile-settings-icon" style="position:absolute; top:-2px; right:-2px; background:var(--bright-gold); border-radius:50%; width:18px; height:18px; display:flex; align-items:center; justify-content:center; font-size:10px; border:1px solid #000;">⚙</div>
        </div>
        <div class="chip-name" onclick="triggerEditPlayer(${index})">${esc(name)}</div>
      `;
    } else {
      chip.innerHTML = `
        <div class="remove-chip" onclick="event.stopPropagation(); removePlayerChip(${index})">✕</div>
        <div class="chip-avatar" onclick="triggerEditPlayer(${index})">${esc(name.charAt(0).toUpperCase())}</div>
        <div class="chip-name" onclick="triggerEditPlayer(${index})">${esc(name)}</div>
      `;
    }

    container.insertBefore(chip, plusStarter);
  });

  if (isOnlineSetup) {
    const friendChip = document.createElement("div");
    friendChip.className = "player-chip";
    friendChip.innerHTML = `
      <div class="chip-avatar">${esc(onlineFriend.name.charAt(0).toUpperCase())}</div>
      <div class="chip-name">${esc(onlineFriend.name)}</div>
    `;
    container.insertBefore(friendChip, plusStarter);
  }

  if (isBotInSetup()) {
    const botChip = document.createElement("div");
    botChip.className = "player-chip bot-chip";
    botChip.innerHTML = `
      <div class="remove-chip" onclick="event.stopPropagation(); toggleDartBot(false)">✕</div>
      <div class="chip-avatar bot-avatar">🤖</div>
      <div class="chip-name">Bot Lvl ${dartBotLevel}</div>
    `;
    container.insertBefore(botChip, plusStarter);
  }

  if (plusStarter) {
    plusStarter.style.display =
      isOnlineSetup || selectedPlayers.length >= getMaxHumanPlayers()
        ? "none"
        : "flex";
  }
}

window.removePlayerChip = (index) => {
  if (index === 0) return;
  selectedPlayers.splice(index, 1);
  renderPlayerChips();
};

document.addEventListener("DOMContentLoaded", () => {
  const nameInput = document.getElementById("prompt-name-input");
  if (nameInput) {
    nameInput.addEventListener("keypress", (e) => {
      if (e.key === "Enter") {
        window.handlePromptConfirm();
      }
    });
  }
});

// --- CHECKOUT TABELLE ---
const checkouts = {
  170: "T20 T20 Bull",
  167: "T20 T19 Bull",
  164: "T20 T18 Bull",
  161: "T20 T17 Bull",
  160: "T20 T20 D20",
  158: "T20 T20 D19",
  157: "T20 T19 D20",
  156: "T20 T20 D18",
  155: "T20 T19 D19",
  154: "T20 T18 D20",
  153: "T20 T19 D18",
  152: "T20 T20 D16",
  151: "T20 T17 D20",
  150: "T20 T18 D18",
  149: "T20 T19 D16",
  148: "T20 T16 D20",
  147: "T20 T17 D18",
  146: "T20 T18 D16",
  145: "T20 T15 D20",
  144: "T20 T20 D12",
  143: "T20 T17 D16",
  142: "T20 T14 D20",
  141: "T20 T19 D12",
  140: "T20 T20 D10",
  139: "T20 T13 D20",
  138: "T20 T18 D12",
  137: "T20 T19 D10",
  136: "T20 T20 D8",
  135: "T20 T17 D12",
  134: "T20 T14 D16",
  133: "T20 T19 D8",
  132: "Bull Bull D16",
  131: "T20 T13 D16",
  130: "T20 T20 D5",
  129: "T19 T16 D12",
  128: "T18 T14 D16",
  127: "T20 T17 D8",
  126: "T19 T19 D6",
  125: "SB T20 D20",
  124: "T20 T16 D8",
  123: "T19 T16 D9",
  122: "T18 T20 D4",
  121: "T20 T11 D14",
  120: "T20 S20 D20",
  119: "T19 T10 D16",
  118: "T20 18 D20",
  117: "T20 17 D20",
  116: "T20 16 D20",
  115: "T20 15 D20",
  114: "T20 14 D20",
  113: "T20 13 D20",
  112: "T20 12 D20",
  111: "T20 11 D20",
  110: "T20 10 D20",
  109: "T20 9 D20",
  108: "T19 19 D16",
  107: "T20 7 D20",
  106: "T20 14 D16",
  105: "SB T20 D10",
  104: "T20 12 D16",
  103: "T19 14 D16",
  102: "T20 10 D16",
  101: "T17 10 D20",
  99: "T19 10 D16",
};
const bogeys = [169, 168, 166, 165, 163, 162, 159];

function getCheckout(score) {
  if (dartGame.outMode === "single") {
    if (score > 180 || score < 1) return "";
    if (score <= 20) return "S" + score;
    if (score === 25) return "SB";
    if (score === 50) return "BULLSEYE";
    if (score <= 40 && score % 2 === 0) return "D" + score / 2;
    if (score <= 60 && score % 3 === 0) return "T" + score / 3;
    return "SINGLE OUT";
  }

  if (score > 170 || score < 2) return "";
  if (bogeys.includes(score)) {
    return t("KEIN FINISH MÖGLICH");
  }
  if (checkouts[score]) return checkouts[score];

  if (score <= 40 && score % 2 === 0) return "D" + score / 2;
  if (score === 50) return "BULLSEYE";

  if (score < 60) {
    if (score % 2 !== 0) {
      if (score > 41) return "S" + (score - 40) + " D20";
      if (score > 33) return "S" + (score - 32) + " D16";
      return "S" + (score - (score - 1)) + " D" + (score - 1) / 2;
    } else {
      return "S" + (score - 40) + " D20";
    }
  }

  if (score <= 100) {
    const targets = [20, 19, 18, 17, 16, 15];
    for (let t of targets) {
      let rest = score - t * 3;
      if (rest > 0 && rest <= 40 && rest % 2 === 0) {
        return "T" + t + " D" + rest / 2;
      }
    }
    if (score <= 70) {
      let sRest = score - 20;
      if (sRest > 0 && sRest <= 40 && sRest % 2 === 0)
        return "S20 D" + sRest / 2;
    }
  }

  return t("FINISH MÖGLICH");
}

function clearBotTimeout() {
  if (botTurnTimeout) {
    clearTimeout(botTurnTimeout);
    botTurnTimeout = null;
  }
}

// --- UI LOGIK ---
// Sonst mit drei Darts angezeigt, mit zweien geht es nur so
const TWO_DART_PATHS = { 110: "T20 Bull", 107: "T19 Bull", 104: "T18 Bull", 101: "T17 Bull" };

// Mitten in der Aufnahme nur Wege, für die die Darts noch reichen
function checkoutPath(score, dartsLeft) {
  if (is27(dartGame)) return "";
  const path = getCheckout(score);
  if (dartsLeft === 3) return path;
  const needed = minFinishDarts(score, dartGame.outMode);
  if (needed === null || needed > dartsLeft) return "";
  const fits = path === "SINGLE OUT" || path.split(" ").length <= dartsLeft;
  return fits ? path : (TWO_DART_PATHS[score] ?? "");
}

// Punktestand und Checkout-Weg auf der Karte eines Spielers
function renderScore(index, score, dartsLeft) {
  const scoreEl = document.getElementById(`score-p${index + 1}`);
  if (!scoreEl) return;
  scoreEl.innerText = signed(score);
  scoreEl.classList.toggle("is-long", scoreEl.innerText.length > 3);
  const path = checkoutPath(score, dartsLeft);
  const coDisplay = document.getElementById(`co-p${index + 1}`);
  if (coDisplay) {
    coDisplay.innerText = path;
    coDisplay.classList.toggle("is-long", path.length > 16);
    coDisplay.style.display = path ? "inline-block" : "none";
  }
}

function updateActiveUI(autoScheduleBot = true) {
  const isSetMode = dartGame.lengthUnit === "sets";

  dartGame.players.forEach((player, index) => {
    const pNum = index + 1;
    const card = document.getElementById(`side-p${pNum}`);
    if (card) {
      const footer = document.getElementById(`avg-p${pNum}`);
      const legCount = document.getElementById(`leg-count-p${pNum}`);
      if (is121(dartGame)) {
        footer.innerHTML = cardFooter(player);
        legCount.innerText = roundText(dartGame, player);
      } else if (is27(dartGame)) {
        footer.innerText = cardFooter27(player);
        legCount.innerText = roundText27(player);
      } else {
        footer.innerText = `3-Dart Avg. ${matchAverage(player).toFixed(2)}`;
        legCount.innerText = player.legs;
      }
      renderScore(index, player.score, 3);
      card.classList.toggle("is-out", !!player.out);

      const setWrap = document.getElementById(`set-wrap-p${pNum}`);
      const setCount = document.getElementById(`set-count-p${pNum}`);
      if (setWrap) setWrap.style.display = isSetMode ? "inline" : "none";
      if (setCount) setCount.innerText = player.sets || 0;

      const nameTag = document.getElementById(`disp-p${pNum}-name`);
      if (nameTag) {
        if (player.isBot) {
          nameTag.innerHTML = `DartBot<div class="p-bot-lvl">Lvl ${player.botLevel}</div>`;
        } else {
          nameTag.innerText = player.name;
        }
      }

      if (index === dartGame.activePlayerIndex) {
        card.classList.add("active-turn");
        document.getElementById("current-player-status").innerText =
          player.isBot
            ? t("🤖 {0} WIRFT", player.name.toUpperCase())
            : t("{0} IST AM ZUG!", player.name.toUpperCase());
      } else {
        card.classList.remove("active-turn");
      }
    }
  });
  const statusText = document.querySelector(".turn-status-bar");
  if (statusText) statusText.style.color = "var(--gold)";
  if (is27(dartGame) && !dartGame.finished) {
    document.getElementById("input-27").innerHTML = inputPanel27(dartGame);
  }

  setDartPadLocked(!!dartGame.players[dartGame.activePlayerIndex].isBot);
  renderOnlineState();

  if (autoScheduleBot) {
    scheduleBotTurnIfNeeded();
  }
}

// --- DARTBOT: ABLAUF EINER AUFNAHME ---
const randomBetween = (min, max) => min + Math.random() * (max - min);

function showBotDarts(fields) {
  const el = document.getElementById("bot-darts");
  if (!el) return;
  el.innerHTML = fields.map((f) => `<span>${esc(f)}</span>`).join("");
}

function scheduleBotTurnIfNeeded() {
  clearBotTimeout();
  showBotDarts([]);
  if (matchEnded || !dartGame || !isArenaVisible()) return;

  const currentPlayer = dartGame.players[dartGame.activePlayerIndex];
  if (!currentPlayer.isBot) return;
  // Erst an die Wurflinie gehen, bei einem möglichen Finish kurz überlegen
  const pause = isCheckableFinish(currentPlayer.score)
    ? randomBetween(1800, 3000)
    : randomBetween(1300, 2200);
  botTurnTimeout = setTimeout(executeBotTurn, pause);
}

// Zeigt die Darts nacheinander und verbucht danach die Aufnahme
function executeBotTurn() {
  if (matchEnded || !dartGame) return;
  const bot = dartGame.players[dartGame.activePlayerIndex];
  if (!bot.isBot) return;

  const visit = throwBotVisit(
    bot.score,
    bot.botLevel,
    dartGame.startScore,
    dartGame.outMode,
  );
  let shown = 0;
  const showNextDart = () => {
    if (shown < visit.fields.length) {
      shown++;
      showBotDarts(visit.fields.slice(0, shown));
      const isLast = shown === visit.fields.length;
      botTurnTimeout = setTimeout(
        showNextDart,
        isLast ? 900 : randomBetween(700, 1300),
      );
      return;
    }
    if (visit.bust) toast(`${bot.name}: BUST!`);
    playVisit({
      s: visit.points,
      d: visit.darts,
      ...(visit.bust ? { b: 1 } : {}),
    });
  };
  showNextDart();
}

// --- LAUFENDES MATCH SPEICHERN & FORTSETZEN ---
const matchStorageKey = (uid) => `fc_match_${uid}`;

function saveMatch() {
  // Nach dem Ende meldet sich das eigene Board noch einmal. Ein beendetes Match
  // darf dann nicht wieder als laufendes gesichert werden.
  if (!currentUser || !dartGame || matchEnded) return;
  try {
    localStorage.setItem(
      matchStorageKey(currentUser.uid),
      JSON.stringify({
        config: dartGame.config,
        log: dartGame.log,
        ...savedInput(), // gewählte Eingabe, gilt für dieses Match
      }),
    );
  } catch (e) {
    console.warn("Match konnte nicht zwischengespeichert werden:", e);
  }
}

function clearSavedMatch() {
  try {
    if (currentUser) localStorage.removeItem(matchStorageKey(currentUser.uid));
  } catch {}
}

function restoreMatch(uid) {
  if (dartGame) return;
  try {
    const saved = JSON.parse(localStorage.getItem(matchStorageKey(uid)));
    const game = saved && replay(saved.config, saved.log);
    // Schon beendet und gespeichert (blieb bis 3.18.0 mit dem Board liegen).
    // Nur bei zwei Geräten kann ein fertiges Match noch auf die Übertragung warten.
    if (game?.finished && !saved.config.online) {
      localStorage.removeItem(matchStorageKey(uid));
    } else if (game) {
      dartGame = game;
      setDartInput(saved.dartInput, saved.boardDone);
      matchEnded = false;
    }
  } catch (e) {
    console.warn("Gespeichertes Match ist nicht lesbar:", e);
    dartGame = null;
  }
  updateMatchTile();
}

// Kachel auf dem Dashboard: "Match starten" oder "Match fortsetzen"
function updateMatchTile() {
  const active = window.hasActiveMatch();
  const training = active ? null : trainingStatus();
  const cricket = active ? null : cricketStatus();
  let title = t("Spiel starten");
  if (active || cricket) title = t("Match fortsetzen");
  else if (training) title = t("Training fortsetzen");
  document.getElementById("match-tile-title").innerText = title;
  document.getElementById("match-tile-text").innerText = active
    ? dartGame.players.map((p) => `${p.name} ${signed(p.score)}`).join(" • ")
    : cricket || training || "X01, Cricket & Training";
}

window.hasActiveMatch = () => !!dartGame && !matchEnded;

const isArenaVisible = () =>
  document.getElementById("counter-arena").style.display !== "none";

// Wird von showView() aufgerufen, sobald die Arena sichtbar ist
window.resumeMatch = () => {
  if (!window.hasActiveMatch()) return;
  setupArena();
  startAudioKeepAlive();
  updateActiveUI(true);
};

// Wird von showView() aufgerufen, wenn eine andere Ansicht gezeigt wird
window.pauseMatch = () => {
  pauseBoard();
  clearBotTimeout();
  stopCaller();
  stopAudioKeepAlive();
  updateMatchTile();
  checkInvites();
};

function endMatchSession() {
  clearBotTimeout();
  stopCaller();
  stopAudioKeepAlive();
  matchEnded = true;
  dartGame = null;
  pendingScore = null;
  pendingVisit = null;
  earlyCall = null;
}

function setupArena() {
  const { players } = dartGame;
  document
    .getElementById("counter-arena")
    .classList.toggle("is-121", is121(dartGame));
  document
    .getElementById("counter-arena")
    .classList.toggle("is-27", is27(dartGame));
  document
    .querySelector(".score-grid")
    ?.setAttribute("data-players", players.length);
  for (let i = 1; i <= 4; i++) {
    const card = document.getElementById(`side-p${i}`);
    if (card) card.style.display = i <= players.length ? "flex" : "none";
  }
}

// 170 ist Training: eigene Statistik, keine Rekorde
const is170 = (config) => config.startScore === 170;
// 121 ebenso, dazu mit eigenen Regeln (game121.js)
const is121 = (config) => config.startScore === 121;
// Bob's 27 ebenso (bob27.js)
const is27 = (config) => config.startScore === START_27;
function replay(config, log) {
  if (is121(config)) return replayGame121(config, log);
  if (is27(config)) return replayGame27(config, log);
  return replayGame(config, log);
}

const lengthSettings = () => ({
  startScore: parseInt(document.getElementById("start-score").value, 10),
  outMode: selectedOutMode,
  lengthMode: selectedLengthMode,
  lengthUnit: selectedLengthUnit,
  targetLegs: selectedLegsCount,
});

window.startDartGame = () => {
  if (setupGame === "tournament") {
    startTournamentMatch();
    return;
  }
  if (setupGame === "online") {
    sendInvite(onlineFriend, selectedPlayers[0], lengthSettings());
    return;
  }
  if (selectedPlayers.length === 0) {
    toast(t("Bitte füge mindestens einen Spieler hinzu!"), "error");
    return;
  }

  const botName = `DartBot (Lvl ${dartBotLevel})`;
  if (setupGame === "cricket") {
    startCricket({
      players: [...selectedPlayers, ...(dartBotEnabled ? [botName] : [])],
      targetLegs: selectedLegsCount,
      // Der DartBot sitzt immer auf dem letzten Platz
      ...(dartBotEnabled && { botLevel: dartBotLevel }),
    });
    return;
  }

  const players = selectedPlayers.map((name) => ({ name, isBot: false }));
  if (setupGame === "121") {
    startMatch({ players, startScore: 121, ...settings121() });
    return;
  }
  if (setupGame === "bob27") {
    startMatch({ players, startScore: START_27, ...settings27() });
    return;
  }
  if (dartBotEnabled) {
    players.push({
      name: botName,
      isBot: true,
      botLevel: dartBotLevel,
    });
  }

  startMatch({
    players,
    ...lengthSettings(),
    ...(setupGame === "170" && {
      startScore: 170,
      lengthMode: "firstto",
      lengthUnit: "legs",
    }),
  });
};

function startMatch(config) {
  unlockAudioContext();
  clearBotTimeout();
  stopCaller();

  dartGame = replay({ ...config, allMisses: true }, []);
  matchEnded = false;
  pendingScore = null;
  pendingVisit = null;
  earlyCall = null;
  // Mit dem eigenen Board, sonst mit dem Ziffernblock
  setDartInput(is27(dartGame) ? "points" : defaultInput());
  saveMatch();

  document.getElementById("match-summary-modal").style.display = "none";
  document.getElementById("points-input").value = "";
  window.showView("counter-arena");
  enqueueCaller([{ file: "game_on.mp3", fallbackText: "Game on!" }], true, () =>
    scheduleBotTurnIfNeeded(),
  );
}

// Turnierspiele anderer Spieler gehen nicht in die eigene Statistik
const countsForHost = () => dartGame.config.tournament?.counts !== false;

function leaveArena(config) {
  if (config?.tournament) window.returnToEvent(config.tournament.eventId);
  else if (config?.online) window.showView("view-dashboard");
  // Nach dem Neuladen der App stünde das Setup sonst auf X01
  else if (config && is170(config)) window.openSetup("170");
  else if (config && is121(config)) window.openSetup("121");
  else if (config && is27(config)) window.openSetup("bob27");
  else window.showView("view-counter");
}

window.resetDartGame = async () => {
  if (window.hasActiveMatch() && is121(dartGame)) {
    quit121();
    return;
  }
  if (window.hasActiveMatch() && onlineInfo()) {
    quitOnlineMatch();
    return;
  }
  const confirmed = await askConfirm(
    t("Match abbrechen? Der Spielstand geht verloren."),
    t("Match abbrechen"),
    t("Weiterspielen"),
  );
  if (!confirmed || !window.hasActiveMatch()) return;
  const { config } = dartGame;
  if (currentUser && countsForHost() && !is27(config)) {
    queueMatch(currentUser.uid, { records: hostRecords(dartGame) });
  }
  clearSavedMatch();
  endMatchSession();
  leaveArena(config);
};

// --- 1. HAUPTFUNKTION: PUNKTE EINGEBEN ---
window.submitPoints = () => {
  unlockAudioContext();
  if (!window.hasActiveMatch() || pendingScore !== null || pendingVisit) return;
  if (!isOwnTurn()) return;
  const player = dartGame.players[dartGame.activePlayerIndex];
  if (player.isBot) return;
  if (isDartInput()) {
    submitDarts();
    return;
  }

  const input = document.getElementById("points-input");
  const val = parseInt(input.value, 10) || 0;
  input.value = "";

  if (!isPossibleScore(val)) {
    toast(t("{0} Punkte sind mit drei Darts nicht möglich.", val), "error");
    return;
  }

  const rest = player.score - val;
  const isSingleOut = dartGame.outMode === "single";

  if (isBust(dartGame, val)) {
    toast(
      rest === 0
        ? t("BUST! {0} kann man nicht mit einem Doppel beenden.", val)
        : t("BUST! Zu viel geworfen."),
      "error",
    );
    bookVisit({ s: val, d: 3, b: 1 });
  } else if (rest === 0) {
    pendingScore = val;
    clearBotTimeout();
    // Nur Dart-Anzahlen anbieten, mit denen dieses Finish möglich ist
    const minDarts = minFinishDarts(val, dartGame.outMode);
    document
      .querySelectorAll("#checkout-modal .checkout-options button")
      .forEach((btn, i) => (btn.disabled = i + 1 < minDarts));
    document.getElementById("checkout-bust-btn").style.display = isSingleOut
      ? "none"
      : "";
    document.getElementById("checkout-modal").style.display = "flex";
  } else {
    bookVisit({ s: val, d: 3 });
  }
};

// Fragt beim Profil-Inhaber nach Fehlversuchen auf Doppel, falls welche möglich
// waren, und verbucht dann die Aufnahme
// Einzelne Darts: Check und Überwerfen stehen schon fest
function submitDarts() {
  const result = readDarts();
  if (!result) return;
  if (result.state === "bust") {
    toast(
      result.rest === 0
        ? t("BUST! Der letzte Dart war kein Doppel.")
        : t("BUST! Zu viel geworfen."),
      "error",
    );
  }
  bookVisit(result.visit, result.maxMissed, result.missed);
}

// knownMissed: höchste Zahl der Fehlversuche, wenn die Darts einzeln bekannt sind
// countedMissed: vom eigenen Board schon gezählt, dann ohne Nachfrage
function bookVisit(visit, knownMissed = null, countedMissed = null) {
  const { activePlayerIndex, players, outMode } = dartGame;
  const max =
    activePlayerIndex === 0 && outMode === "double" && countsForHost()
      ? (knownMissed ?? maxMissedDoubles(players[0].score, visit))
      : 0;
  if (max === 0) {
    playVisit(visit);
    return;
  }
  if (countedMissed !== null) {
    playVisit({ ...visit, m: countedMissed });
    return;
  }
  pendingVisit = visit;
  clearBotTimeout();
  const isCheckout = !visit.b && visit.s === players[0].score;
  document.getElementById("double-attempt-text").innerText = isCheckout
    ? t("Wie viele Darts gingen vor dem Treffer am Doppel vorbei?")
    : t("Wie viele Darts gingen auf ein Doppel-Feld?");
  document
    .querySelectorAll("#double-attempt-modal .checkout-options button")
    .forEach((btn, i) => (btn.style.display = i > max ? "none" : ""));
  document.getElementById("double-attempt-modal").style.display = "flex";
}

// Schließt die Fenster und liefert die wartende Punktzahl (oder null)
function takePendingScore() {
  const val = pendingScore;
  pendingScore = null;
  pendingVisit = null;
  document.getElementById("checkout-modal").style.display = "none";
  document.getElementById("double-attempt-modal").style.display = "none";
  return val;
}

window.cancelPendingScore = () => {
  takePendingScore();
};

window.confirmDoubleAttempts = (attempts) => {
  unlockAudioContext();
  const visit = pendingVisit;
  takePendingScore();
  if (visit) playVisit({ ...visit, m: attempts });
};

window.confirmNoDouble = () => {
  unlockAudioContext();
  const val = takePendingScore();
  if (val !== null) bookVisit({ s: val, d: 3, b: 1 });
};

// --- 2. CHECKOUT BESTÄTIGEN ---
window.confirmCheckout = (checkoutDarts) => {
  unlockAudioContext();
  const val = takePendingScore();
  if (val !== null) bookVisit({ s: val, d: checkoutDarts });
};

// --- 3. AUFNAHME VERBUCHEN (Mensch und Bot) ---
function playVisit(visit) {
  clearBotTimeout();
  const heard = earlyCall;
  earlyCall = null;
  commitDarts();
  const player = dartGame.players[dartGame.activePlayerIndex];
  if (!player.isBot) showBotDarts([]);
  if (is121(dartGame)) {
    play121Visit(visit, heard);
    return;
  }
  const result = applyVisit(dartGame, visit);

  // Ein Match von zwei Geräten endet erst, wenn beide denselben Stand haben
  if (result === "match" && !onlineInfo()) {
    finishMatch(player, heard);
    return;
  }

  // Die Ansage zum Matchende kommt erst aus synced
  if (result === "match") earlyCall = heard;
  saveMatch();
  updateActiveUI(false);
  if (onlineInfo()) syncLog();
  if (result === "match") return;
  const continueMatch = () => scheduleBotTurnIfNeeded();

  if (result === "leg" || result === "set") {
    announceVisit(gameShotCall(result), [], heard, continueMatch);
  } else {
    const nextPlayer = dartGame.players[dartGame.activePlayerIndex];
    announceScoreAndNext(
      visit.s,
      result === "bust",
      // Bei zwei Geräten hört jeder "You require" nur für den eigenen Rest
      isOwnTurn() ? nextPlayer : null,
      continueMatch,
      heard,
    );
  }
}

// --- MATCH VON ZWEI GERÄTEN ---
// config.online: { id, role, uid, base }, der Abgleich steht in online-match.js.
// Auf jedem Gerät ist der Profil-Inhaber Spieler 0.
const onlineInfo = () => dartGame?.config.online;
const opponentName = () => dartGame.players[1].name;
const isOwnTurn = () =>
  !onlineInfo() || (dartGame.activePlayerIndex === 0 && !dartGame.finished);

const onlineGame = {
  isBusy: isGameRunning,
  isPlaying: () =>
    isArenaVisible() ||
    ["view-cricket", "view-training"].includes(
      document.querySelector(".view.active")?.id,
    ),
  start(online, settings, [ownName, friendName]) {
    if (dartGame) endMatchSession(); // die Zusammenfassung war noch offen
    startMatch({
      players: [ownName || currentUserData.name, friendName].map((name) => ({
        name,
        isBot: false,
      })),
      ...settings,
      // Wer einlädt, wirft an
      starter: online.role === "a" ? 0 : 1,
      online,
    });
    openLink(online);
  },
  save: saveMatch,
  getLog: () => encodeLog(dartGame.log),
  adopt: adoptOnlineLog,
  synced() {
    if (!dartGame?.finished || matchEnded) return;
    finishMatch(dartGame.players[dartGame.log.at(-1).p], earlyCall);
  },
  watch: renderLiveThrow,
  ended() {
    const name = opponentName();
    toast(t("{0} hat das Match beendet. Es wurde nicht gespeichert.", name));
    leaveOnlineMatch();
  },
};

// Stand vom anderen Gerät. isConflict: eine eigene Eingabe passt nicht mehr dazu
function adoptOnlineLog(text, isConflict) {
  const log = text ? decodeLog(text) : [];
  const { length } = dartGame.log;
  // Die Lage der Darts vom eigenen Board wird nicht übertragen, hier bleibt sie
  log.forEach((visit, i) => {
    const known = dartGame.log[i];
    if (known?.t && encodeLog([known]) === encodeLog([visit])) visit.t = known.t;
  });
  const isNext =
    log.length === length + 1 &&
    encodeLog(log.slice(0, -1)) === encodeLog(dartGame.log);
  if (isNext && isArenaVisible()) {
    const visit = log.at(-1);
    if (visit.b) toast(`${opponentName()}: BUST!`);
    playVisit(visit);
    return;
  }
  takePendingScore();
  document.getElementById("points-input").value = "";
  clearDarts();
  stopCaller();
  earlyCall = null;
  dartGame = replay(dartGame.config, log);
  saveMatch();
  updateActiveUI(false);
  updateMatchTile();
  if (isConflict) {
    toast(
      t("{0} war schneller. Deine letzte Eingabe zählt nicht.", opponentName()),
      "error",
    );
  } else if (log.length < length) {
    toast(t("{0} hat die letzte Aufnahme zurückgenommen.", opponentName()));
  }
}

// Sperrt die Eingabe, solange der andere wirft
function renderOnlineState() {
  const isLocked = !isOwnTurn();
  document
    .getElementById("counter-arena")
    .classList.toggle("is-locked", isLocked);
  let text = "...";
  if (isLocked) {
    text = dartGame.finished
      ? t("Wird übertragen …")
      : t("{0} gibt ein …", opponentName());
  }
  document.getElementById("points-input").placeholder = text;
  if (onlineInfo() && !matchEnded && !isOnline()) {
    document.getElementById("current-player-status").innerText =
      t("KEINE VERBINDUNG");
  }
  renderLiveThrow();
}

// Zeigt die Darts des anderen, solange er mit „Board“ oder „Darts“ wirft
function renderLiveThrow() {
  const thrown =
    window.hasActiveMatch() && onlineInfo() && !dartGame.finished && !isOwnTurn()
      ? watchThrow(dartGame.log.length)
      : null;
  document.getElementById("counter-arena").classList.toggle("is-live", !!thrown);
  if (!thrown) return;

  const { activePlayerIndex, players, outMode } = dartGame;
  const { score } = players[activePlayerIndex];
  const darts = thrown.labels.map(parseDart);
  const { state, visit } = dartsVisit({ score, outMode }, darts);
  const isBoard = thrown.input === "b";
  const isClosed = state !== "open";

  document.querySelectorAll("#live-darts i").forEach((slot, i) => {
    const label = darts[i]?.label ?? "–";
    slot.innerText = label;
    slot.classList.toggle("is-empty", !darts[i]);
    slot.classList.toggle("is-long", label.length > 3);
    slot.classList.toggle("is-ring", /^[DTB]/.test(label));
  });
  document.getElementById("points-input").placeholder = darts.reduce(
    (sum, dart) => sum + dart.points,
    0,
  );
  const name = opponentName();
  document.querySelector("#live-view .board-state span").innerText = t("Live von {0}", name);
  let text = t("{0} gibt ein …", name);
  if (mustPull()) text = t("Zieh deine Darts");
  else if (isBoard) text = isClosed ? t("{0} entfernt die Darts", name) : t("{0} wirft …", name);
  document.getElementById("live-next").innerText = text;

  if (!isBoard) return;
  if (countsEachDart()) {
    const rest = state === "bust" ? score : score - visit.s;
    renderScore(activePlayerIndex, rest, isClosed ? 3 : 3 - darts.length);
  }
  // Ansage wie beim Werfer, sobald alle Darts stecken
  if (darts.length === 0) earlyCall = null;
  else if (isClosed && isArenaVisible()) announceEarly(visit);
}

// Erst nach dem Eintragen senden, sonst verschwinden die Darts beim anderen kurz
let liveTimeout = null;
function refreshLiveThrow() {
  if (liveTimeout || !window.hasActiveMatch() || !onlineInfo()) return;
  liveTimeout = setTimeout(() => {
    liveTimeout = null;
    if (!window.hasActiveMatch() || !onlineInfo()) return;
    if (isOwnTurn()) {
      const shown = shownDarts();
      shareThrow(shown && { visits: dartGame.log.length, ...shown });
    } else renderLiveThrow();
  }, 50);
}
onConnectionChange(() => {
  if (window.hasActiveMatch() && onlineInfo()) updateActiveUI(false);
});

async function quitOnlineMatch() {
  const confirmed = await askConfirm(
    t("Match abbrechen? Es endet auch für {0} und wird nicht gespeichert.", opponentName()),
    t("Match abbrechen"),
    t("Weiterspielen"),
  );
  if (!confirmed || !window.hasActiveMatch() || !onlineInfo()) return;
  endLink("off");
  leaveOnlineMatch();
}

function leaveOnlineMatch() {
  const { config } = dartGame;
  const wasVisible = isArenaVisible();
  takePendingScore();
  clearSavedMatch();
  endMatchSession();
  if (wasVisible) leaveArena(config);
  else updateMatchTile();
}

// --- TRAININGSSPIEL 121 ---
function play121Visit(visit, heard) {
  const result = applyVisit121(dartGame, visit);
  const { finished } = dartGame;
  if (finished) {
    finish121();
  } else {
    saveMatch();
    updateActiveUI(false);
  }

  const next = finished
    ? null
    : dartGame.players[dartGame.activePlayerIndex];
  if (result === "check") {
    announceVisit(
      gameShotCall(finished ? "match" : "leg"),
      next ? requireCalls(next) : [],
      heard,
    );
  } else {
    announceScoreAndNext(visit.s, !!visit.b, next, null, heard);
  }
}

// Von Hand beenden: Fertige Versuche kommen in die Statistik
async function quit121() {
  const hasResult = dartGame.players[0].attempts.length > 0;
  const confirmed = await askConfirm(
    hasResult
      ? t("Spiel beenden? Dein Ergebnis wird in der Statistik gespeichert.")
      : t("Spiel beenden? Es ist noch kein Versuch fertig, gespeichert wird nichts."),
    hasResult ? t("Beenden & speichern") : t("Beenden"),
    t("Weiterspielen"),
  );
  if (!confirmed || !window.hasActiveMatch()) return;
  if (hasResult) {
    clearBotTimeout();
    stopCaller();
    dartGame = withoutOpenAttempt(dartGame);
    finish121();
    return;
  }
  const { config } = dartGame;
  clearSavedMatch();
  endMatchSession();
  leaveArena(config);
}

const finish121 = () => finishTraining(stats121, summary121);

// Ende von 121 und Bob's 27: speichern und Ergebnis zeigen
function finishTraining(createStats, createSummary) {
  matchEnded = true;
  // Erst in die Warteschlange, dann das laufende Spiel löschen
  if (currentUser) queueMatch(currentUser.uid, { stats: createStats() });
  clearSavedMatch();
  stopAudioKeepAlive();
  updateActiveUI(false);

  const { label, title, meta, cards } = createSummary(dartGame);
  document.getElementById("summary-label").innerText = label;
  document.getElementById("summary-winner-name").innerText =
    title.toUpperCase();
  document.getElementById("summary-match-meta").innerText = meta;
  document.getElementById("summary-players-list").innerHTML = cards;
  document.getElementById("summary-rematch-btn").style.display = "";
  document.getElementById("match-summary-modal").style.display = "flex";
}

// Lage der Darts vom eigenen Board (board-stats.js)
function boardStats() {
  const boardDarts = encodeBoardDarts(dartGame.log);
  return boardDarts && { boardDarts };
}

function stats121() {
  const { config, players, log } = dartGame;
  const { attempts, checks, highCheck } = attemptStats(players[0].attempts);
  const winner = players.length > 1 ? winner121(dartGame) : null;
  return {
    v: 3,
    uid: currentUser.uid,
    name: `121 • ${config.dartsPerCheck} Darts pro Check • ${roundsLabel(config.rounds)}`,
    mode: "121",
    startScore: 121,
    outMode: "double",
    dartsPerCheck: config.dartsPerCheck,
    safehouseRule: config.safehouseRule,
    rounds: config.rounds,
    attempts,
    checks,
    highCheck,
    players: players.map((p) => p.name),
    // Bei Gleichstand gibt es weder Sieger noch Verlierer
    ...(winner && { winner: winner.name, won: winner === players[0] }),
    createdAt: Date.now(),
    log: encodeLog(log),
    ...boardStats(),
  };
}

// --- TRAININGSSPIEL BOB'S 27 ---
function play27Visit(hits) {
  unlockAudioContext();
  if (!window.hasActiveMatch()) return;
  const field = nextField(dartGame.players[dartGame.activePlayerIndex]);
  applyVisit27(dartGame, { s: hits, d: 3 });
  if (dartGame.finished) {
    finishTraining(stats27, summary27);
  } else {
    saveMatch();
    updateActiveUI(false);
  }
  announceScoreAndNext(hits * doubleValue(field), hits === 0, null);
}

document.getElementById("input-27").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  if ("undo" in button.dataset) window.undoLastMove();
  else play27Visit(Number(button.dataset.hits));
});

function stats27() {
  const { config, players, log } = dartGame;
  const { score, out, hits, darts } = playerStats27(players[0]);
  const winner = players.length > 1 ? winner27(dartGame) : null;
  return {
    v: 3,
    uid: currentUser.uid,
    name: `Bob's 27 • ${modeLabel27(config.hard)}`,
    mode: "bob27",
    hard: config.hard,
    points: score,
    out,
    hits,
    darts,
    players: players.map((p) => p.name),
    // Bei Gleichstand gibt es weder Sieger noch Verlierer
    ...(winner && { winner: winner.name, won: winner === players[0] }),
    createdAt: Date.now(),
    log: encodeLog(log),
  };
}

const matchModeLabel = () =>
  `${dartGame.lengthMode === "bestof" ? "Best of" : "First to"} ${dartGame.targetLegs} ${dartGame.lengthUnit === "sets" ? "Sets" : "Legs"}`;

function finishMatch(winner, heard = null) {
  matchEnded = true;
  // Erst in die Warteschlange, dann das laufende Match löschen
  if (currentUser) {
    queueMatch(currentUser.uid, {
      ...(countsForHost() && {
        stats: matchStats(winner),
        records: hostRecords(dartGame),
      }),
      ...(dartGame.config.tournament && {
        tournament: tournamentResult(dartGame),
      }),
    });
  }
  clearSavedMatch();
  if (onlineInfo()) endLink("done");
  stopAudioKeepAlive();
  updateActiveUI(false);
  announceVisit(gameShotCall("match"), [], heard);
  showMatchSummary(winner);
}

// Profil-Rekorde: höchstes Finish und bestes Leg (getrennt nach Startwert)
function hostRecords(game) {
  if (game.hostLegs.length === 0 || is170(game)) return null;
  return {
    highFinish: Math.max(...game.hostLegs.map((l) => l.finish)),
    [`bestLeg${game.startScore}`]: Math.min(
      ...game.hostLegs.map((l) => l.darts),
    ),
  };
}

function matchStats(winner) {
  const host = dartGame.players[0];
  const hostWon = winner === host;
  const outShort = dartGame.outMode === "single" ? "SO" : "DO";
  const scoreString = dartGame.players
    .map((p) => (dartGame.lengthUnit === "sets" ? p.sets : p.legs))
    .join(":");
  const training = dartGame.players.length > 1 ? "" : "Training ";

  return {
    // Ab Version 2 zählen überworfene Aufnahmen im Average mit, ab Version 3
    // sind alle Fehlversuche auf Doppel erfasst (Grundlage der Doppelquote)
    v: dartGame.config.allMisses ? 3 : 2,
    uid: currentUser.uid,
    name: `${matchModeLabel()} • ${dartGame.startScore} (${outShort}) — ${training}${scoreString}`,
    mode: is170(dartGame) ? "170" : "x01",
    startScore: dartGame.startScore,
    outMode: dartGame.outMode,
    finalAvg: parseFloat(matchAverage(host).toFixed(2)),
    first9Avg: parseFloat(first9Average(host).toFixed(2)),
    dartsUsed: host.bestLegDarts || 0,
    bestLeg: host.bestLegDarts,
    highScore: host.highScore,
    missedDoubles: host.missedDoubles,
    players: dartGame.players.map((p) => p.name),
    legsScore: scoreString,
    winner: winner.name,
    won: hostWon,
    result: hostWon ? "WIN" : "LOSS",
    createdAt: Date.now(),
    checkoutDart: host.lastCheckoutDart,
    log: encodeLog(dartGame.log),
    ...boardStats(),
    ...(dartGame.config.tournament && {
      tournament: dartGame.config.tournament.eventName,
    }),
  };
}

// --- MATCH-SUMMARY FUNKTIONEN ---
const matchSettings = () => ({
  players: dartGame.players.map((p) => p.name),
  startScore: dartGame.startScore,
  outMode: dartGame.outMode,
});

function showMatchSummary(winner) {
  const modal = document.getElementById("match-summary-modal");
  if (!modal) return;

  document.getElementById("summary-label").innerText = t("Match beendet");
  const isSetMode = dartGame.lengthUnit === "sets";
  const winnerEl = document.getElementById("summary-winner-name");
  const metaEl = document.getElementById("summary-match-meta");
  const listEl = document.getElementById("summary-players-list");

  const modeLabel = `${dartGame.lengthMode === "bestof" ? "Best of" : "First to"} ${dartGame.targetLegs} ${isSetMode ? "Sets" : "Legs"}`;
  const outLabel = dartGame.outMode === "single" ? "Single Out" : "Double Out";

  if (winnerEl) winnerEl.innerText = winner.name.toUpperCase();
  if (metaEl)
    metaEl.innerText = is170(dartGame)
      ? t("170 • {0} {1} zum Sieg • {2}", dartGame.targetLegs, dartGame.targetLegs === 1 ? "Leg" : "Legs", outLabel)
      : `${modeLabel} • ${dartGame.startScore} • ${outLabel}`;

  // Bei 170 zählen statt First 9 und High Score die Darts pro Leg
  const replay = is170(dartGame)
    ? replayMatch({ ...matchSettings(), log: encodeLog(dartGame.log) })
    : null;

  if (listEl) {
    listEl.innerHTML = dartGame.players
      .map((p, index) => {
        const matchAvg = matchAverage(p).toFixed(2);
        const f9Avg = first9Average(p).toFixed(2);
        const bestLeg = p.bestLegDarts ? t("{0} Darts", p.bestLegDarts) : "-";
        const isWinner = p === winner;
        const legDarts = replay && wonLegDarts(replay, index);
        const values = replay
          ? [
              [t("Bestes Leg"), bestLeg],
              [t("Ø Darts pro Leg"), legDarts ? decimal(legDarts, 1) : "-"],
              ["High Finish", replay.players[index].highFinish ?? "-"],
              ["3-Dart Avg", matchAvg],
            ]
          : [
              ["3-Dart Avg", matchAvg],
              ["First 9 Avg", f9Avg],
              [t("Bestes Leg"), bestLeg],
              ["High Score", p.highScore || 0],
            ];
        const scoreLabel = isSetMode ? `${p.sets || 0} Sets` : `${p.legs} Legs`;

        return `
          <div class="summary-player-card ${isWinner ? "is-winner" : ""}">
            <div class="summary-player-header">
              <span class="summary-player-name">${p.isBot ? "🤖 " : ""}${esc(p.name)} ${isWinner ? "🏆" : ""}</span>
              <span class="summary-player-legs">${scoreLabel}</span>
            </div>
            <div class="summary-stats-grid">
              ${values
                .map(
                  ([label, value]) => `
              <div class="summary-stat-item">
                <span class="summary-stat-label">${label}</span>
                <span class="summary-stat-value">${value}</span>
              </div>`,
                )
                .join("")}
            </div>
          </div>
        `;
      })
      .join("");
  }

  // Ein Turnierspiel zählt genau einmal
  document.getElementById("summary-rematch-btn").style.display = dartGame.config
    .tournament
    ? "none"
    : "";
  modal.style.display = "flex";
}

window.rematchDartGame = () => {
  const { config, players } = dartGame;
  if (config.online) {
    window.closeMatchSummary();
    sendInvite(
      { uid: config.online.uid, name: players[1].name },
      players[0].name,
      config,
    );
    return;
  }
  startMatch(dartGame.config);
};

window.closeMatchSummary = () => {
  const config = dartGame?.config;
  endMatchSession();
  const modal = document.getElementById("match-summary-modal");
  if (modal) modal.style.display = "none";
  leaveArena(config);
};

// Score am PC über die Tastatur: Ziffernblock und obere Zahlenreihe
const isVisible = (id) => document.getElementById(id)?.offsetParent != null;

document.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  if (!window.hasActiveMatch()) return;
  // Bob's 27: 0 bis 3 Treffer
  if (isVisible("input-27")) {
    const isHits = /^[0-3]$/.test(event.key) && !event.repeat;
    if (!isHits || document.querySelector(".fc-confirm")) return;
    play27Visit(Number(event.key));
    event.preventDefault();
    return;
  }
  if (!isVisible("input-menu-btn")) return;
  // Offene Abfragen (Checkout, Doppel, Abbruch) gehen vor
  if (pendingScore !== null || pendingVisit) return;
  if (document.querySelector(".fc-confirm")) return;

  if (isDartInput()) {
    if (event.key === "Backspace") removeDart();
    else if (event.key !== "Enter") return;
    else if (!event.repeat) window.submitPoints();
  } else if (/^[0-9]$/.test(event.key)) window.pressNum(event.key);
  else if (event.key === "Backspace") window.pressNum("DEL");
  else if (event.key === "Enter") {
    if (!event.repeat) window.submitPoints();
  } else return;
  // Sonst löst Enter zusätzlich den zuletzt angeklickten Knopf aus
  event.preventDefault();
});

window.undoLastMove = () => {
  if (matchEnded || !dartGame) return;
  if (onlineInfo()) {
    if (dartGame.finished) return;
    // Nur die eigene letzte Aufnahme, solange der andere nicht geworfen hat
    if (dartGame.log.at(-1)?.p === 1) {
      toast(t("Zurücknehmen kannst du nur deine eigene letzte Aufnahme."));
      return;
    }
  }
  clearBotTimeout();
  stopCaller();
  const previous = undoVisit(dartGame, replay);
  if (previous) {
    dartGame = previous;
    saveMatch();
  } else {
    toast(t("Es gibt nichts zum Zurücknehmen."));
  }
  document.getElementById("points-input").value = "";
  undoDarts();
  updateActiveUI(true);
  if (onlineInfo()) syncLog();
};

// Punkte, einzelne Darts oder eigenes Board (dart-input.js)
initDartInput({
  getPlayer: () => {
    if (!window.hasActiveMatch() || !isOwnTurn()) return null;
    const player = dartGame.players[dartGame.activePlayerIndex];
    return player.isBot ? null : { score: player.score, outMode: dartGame.outMode };
  },
  onChange: () => {
    document.getElementById("points-input").value = "";
    saveMatch();
  },
  isBusy: () => pendingScore !== null || !!pendingVisit,
  canUseBoard: () => !is27(dartGame),
  isTyping: () => document.getElementById("points-input").value !== "",
  // Darts am eigenen Board: Aufnahme vollständig, noch stecken die Darts.
  // null: keine Darts mehr, die nächste Ansage gehört zu einer neuen Aufnahme
  onClosed: (visit) => {
    if (visit) announceEarly(visit);
    else earlyCall = null;
  },
  // Rest nach den bisherigen Darts, wenn jeder Dart sofort zählt
  onRest: (rest, dartsLeft) => {
    const { activePlayerIndex, players } = dartGame;
    renderScore(activePlayerIndex, rest ?? players[activePlayerIndex].score, dartsLeft);
  },
  onRender: refreshLiveThrow,
  // Alle Darts gezogen. Ist die Arena nicht offen, wartet die Aufnahme auf OK.
  onPulled: () => {
    if (window.hasActiveMatch() && isArenaVisible()) submitDarts();
  },
});

/* --- NUMPAD LOGIK --- */
window.pressNum = (num) => {
  unlockAudioContext();
  if (!isOwnTurn()) return;
  const input = document.getElementById("points-input");

  if (num === "CLR") {
    input.value = "";
  } else if (num === "DEL") {
    input.value = input.value.slice(0, -1);
  } else {
    if (input.value.length < 3) {
      input.value += num;
    }
  }
};
