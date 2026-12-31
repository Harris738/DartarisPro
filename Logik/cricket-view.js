// --- CRICKET SPIELEN ---
// Das laufende Match liegt auf dem Gerät und lässt sich nach dem Schließen der
// App fortsetzen. Das Setup davor teilt sich Cricket mit X01 (counter.js).
import { currentUser } from "./auth.js";
import { esc, toast, askConfirm } from "./ui.js";
import { queueMatch } from "./outbox.js";
import { throwBotCricketDart, visitForm } from "./bot.js";
import {
  unlockAudioContext,
  startAudioKeepAlive,
  stopCaller,
  enqueueCaller,
} from "./caller.js";
import {
  NUMBERS,
  dartCode,
  dartLabel,
  cricketState,
  cricketEntry,
  marksPerRound,
} from "./cricket.js";
import { t, decimal } from "./i18n.js";

const container = document.getElementById("cricket-content");
const storageKey = (uid) => `fc_cricket_${uid}`;

let session = null; // { config: { players, targetLegs, botLevel? }, log }
let sessionUid = null;
let lastConfig = null; // für die Revanche
let multiplier = 1; // 1 = Single, 2 = Doppel, 3 = Triple
let botTimeout = null;
let botForm = 1; // gilt für eine ganze Aufnahme des DartBots

// Laufendes Match des angemeldeten Nutzers oder null
function loadSession() {
  if (!currentUser) return null;
  if (sessionUid !== currentUser.uid) {
    sessionUid = currentUser.uid;
    try {
      session = JSON.parse(localStorage.getItem(storageKey(sessionUid)));
    } catch {
      session = null;
    }
  }
  return session;
}

function saveSession() {
  try {
    if (session) {
      localStorage.setItem(storageKey(sessionUid), JSON.stringify(session));
    } else {
      localStorage.removeItem(storageKey(sessionUid));
    }
  } catch (error) {
    console.warn("Cricket konnte nicht zwischengespeichert werden:", error);
  }
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// Mit botLevel ist der letzte Spieler der DartBot
const isBot = (config, index) =>
  Boolean(config.botLevel) && index === config.players.length - 1;
const nameOf = (config, index) =>
  isBot(config, index) ? "DartBot" : config.players[index];

const announce = (file, fallbackText) =>
  enqueueCaller([{ file, fallbackText }], true);

export const hasActiveCricket = () => loadSession() !== null;

// Text für die Kachel auf dem Dashboard
export function cricketStatus() {
  if (!loadSession()) return null;
  const { players } = cricketState(session.config, session.log);
  if (players.length === 1) return `Cricket • ${players[0].darts} Darts`;
  return `Cricket • ${players.map((p, i) => `${nameOf(session.config, i)} ${p.score}`).join(" • ")}`;
}

export function startCricket(config) {
  if (!currentUser) return;
  unlockAudioContext();
  loadSession(); // merkt sich den Nutzer
  session = { config, log: [] };
  multiplier = 1;
  saveSession();
  window.showView("view-cricket");
  announce("game_on.mp3", "Game on!");
}

// --- ANSICHT ---
// Die üblichen Zeichen: Strich, Kreuz, Kreuz im Kreis
const MARKS = [
  "",
  '<path d="M7 17 17 7" />',
  '<path d="M7 17 17 7M7 7l10 10" />',
  '<path d="M7.5 16.5l9-9M7.5 7.5l9 9" /><circle cx="12" cy="12" r="10" />',
];
const markCell = (marks) =>
  `<td>${marks ? `<svg viewBox="0 0 24 24" role="img" aria-label="${marks === 3 ? "zu" : t("{0} Treffer", marks)}" class="${marks === 3 ? "closed" : ""}">${MARKS[marks]}</svg>` : ""}</td>`;

// Zu zweit stehen die Zahlen in der Mitte, sonst links. dead: bei allen zu
function boardTable(players) {
  const middle = players.length === 2;
  return `
    <table class="ck-board">
      ${NUMBERS.map((n) => {
        const label = `<th scope="row">${n === 25 ? "Bull" : n}</th>`;
        const cells = players.map((p) => markCell(p.board[n]));
        const dead = players.every((p) => p.board[n] === 3);
        return `<tr class="${dead ? "dead" : ""}">${middle ? cells[0] + label + cells[1] : label + cells.join("")}</tr>`;
      }).join("")}
    </table>`;
}

const numberButton = (label, field, marks = "") =>
  `<button type="button" data-field="${field}" data-marks="${marks}">${label}</button>`;

function render() {
  const { config, log } = session;
  const { players, active, visit } = cricketState(config, log);
  const count = players.length;
  const botTurn = isBot(config, active);
  const dartNumber = !visit || visit.done ? 1 : visit.darts.length + 1;

  container.innerHTML = `
    <div class="ck-head">
      <h2 class="tr-title">Cricket</h2>
      <button type="button" data-undo aria-label="${t("Rückgängig")}" ${log.length ? "" : "disabled"}>↩</button>
    </div>
    <div class="ck-scores count-${count}">
      ${players
        .map(
          (p, i) => `
        <div class="st-card ${i === active ? "active" : ""}">
          <div class="st-label ck-name">${esc(nameOf(config, i))}</div>
          <div class="ck-score">${count === 1 ? plural(p.legDarts, "Dart") : p.score}</div>
          <div class="st-label">Legs ${p.legs}/${config.targetLegs}</div>
        </div>`,
        )
        .join("")}
    </div>
    <div class="st-card ck-table">${boardTable(players)}</div>
    <div class="ck-turn st-label">
      <span class="ck-name"><b>${esc(nameOf(config, active))}</b>${t("{0} · Dart {1} von 3", botTurn ? ` ${t("wirft")}` : "", dartNumber)}</span>
      <span class="ck-darts">${
        visit
          ? `${visit.done ? `<i>${esc(nameOf(config, visit.player))}</i>` : ""}${visit.darts.map((d) => `<span>${dartLabel(d)}</span>`).join("")}`
          : ""
      }</span>
    </div>
    <fieldset class="ck-input" ${botTurn ? "disabled" : ""}>
    <div class="ck-buttons three">
      ${["Single", t("Doppel|Feld"), "Triple"]
        .map(
          (label, i) =>
            `<button type="button" data-multiplier="${i + 1}" aria-pressed="${multiplier === i + 1}">${label}</button>`,
        )
        .join("")}
    </div>
    <div class="ck-buttons four">
      ${NUMBERS.slice(0, 6)
        .map((n) => numberButton(n, n))
        .join("")}
      ${numberButton("SB", 25, 1)}
      ${numberButton("Bull", 25, 2)}
    </div>
    <button type="button" class="ck-miss" data-miss>${t("Daneben")}</button>
    </fieldset>`;
}

function renderResult(config, log) {
  const { players, legs, winner } = cricketState(config, log);
  const solo = players.length === 1;
  container.innerHTML = `
    <h2 class="tr-title">Cricket</h2>
    <div class="st-card tr-center">
      <div class="st-label">${solo ? t("Alles zu mit") : t("Gewonnen hat")}</div>
      <div class="ck-winner">${solo ? plural(players[0].darts, "Dart") : esc(nameOf(config, winner))}</div>
      <div class="st-label">${solo ? plural(legs.length, "Leg") : `${players.map((p) => p.legs).join(" : ")} Legs`}</div>
    </div>
    <div class="st-card">
      <table class="ck-result">
        <tr><th>${t("Spieler")}</th><th>Legs</th><th>MPR</th></tr>
        ${players
          .map(
            (p, i) =>
              `<tr><td class="ck-name">${esc(nameOf(config, i))}</td><td>${p.legs}</td><td>${decimal(marksPerRound(p), 2)}</td></tr>`,
          )
          .join("")}
      </table>
      <p class="st-label">${t("MPR: Treffer pro Aufnahme mit drei Darts")}</p>
    </div>
    <div class="st-card">
      ${legs
        .map(
          (leg, i) =>
            `<div class="st-row ck-leg"><span class="ck-name">Leg ${i + 1}${solo ? "" : ` · ${esc(nameOf(config, leg.winner))}`}</span><span class="st-label">${solo ? plural(leg.darts, "Dart") : leg.scores.join(" : ")}</span></div>`,
        )
        .join("")}
    </div>
    <div class="tr-buttons two">
      <button type="button" data-close>${t("Fertig")}</button>
      <button type="button" data-again class="gold">${solo ? t("Nochmal") : t("Revanche")}</button>
    </div>`;
}

// Wird von showView() aufgerufen. Beim Verlassen beendet pauseMatch() in
// counter.js den Ansager.
export function openCricket() {
  if (!loadSession()) return;
  startAudioKeepAlive();
  render();
  scheduleBot();
}

// --- DARTBOT ---
// Wirft seine Darts einzeln, solange die Seite zu sehen ist. Nach dem
// Zurückkommen macht er dort weiter, wo er aufgehört hat.
function scheduleBot() {
  clearTimeout(botTimeout);
  if (!session) return;
  const { config, log } = session;
  const { players, active, visit } = cricketState(config, log);
  if (!isBot(config, active)) return;
  const isFirst = !visit || visit.done;
  if (isFirst) botForm = visitForm();
  // Vor der Aufnahme an die Wurflinie gehen, bei neuem Leg die Ansage abwarten
  const isNewLeg = players.every((p) => p.legDarts === 0);
  let pause = isFirst ? 1300 + Math.random() * 900 : 800 + Math.random() * 500;
  if (isNewLeg) pause += 1500;
  botTimeout = setTimeout(throwBotDart, pause);
}

function throwBotDart() {
  const view = document.getElementById("view-cricket");
  if (!view.classList.contains("active") || !loadSession()) return;
  const { config, log } = session;
  const { players, active } = cricketState(config, log);
  if (!isBot(config, active)) return;
  throwDart(throwBotCricketDart(players, active, config.botLevel, botForm));
}

function throwDart(code) {
  const legsBefore = cricketState(session.config, session.log).legs.length;
  session.log.push(code);
  multiplier = 1;
  const { players, legs, winner } = cricketState(session.config, session.log);

  if (winner !== null) return finish();
  saveSession();
  render();
  if (legs.length > legsBefore) {
    const leg = legs.at(-1);
    toast(
      players.length === 1
        ? t("Leg geschafft mit {0}!", plural(leg.darts, "Dart"))
        : t("Leg für {0}!", nameOf(session.config, leg.winner)),
    );
    announce("game_shot_leg.mp3", "Game shot, and the leg!");
  }
  scheduleBot();
}

// Letzten eigenen Dart zurücknehmen, samt allem, was der DartBot danach
// geworfen hat
function undoDart() {
  const { config, log } = session;
  while (log.length && isBot(config, cricketState(config, log).visit.player)) {
    log.pop();
  }
  log.pop();
  multiplier = 1;
  saveSession();
  render();
  scheduleBot();
}

function finish() {
  const { config, log } = session;
  // Erst in die Warteschlange, dann das laufende Match löschen
  queueMatch(currentUser.uid, {
    stats: cricketEntry(currentUser.uid, config, log),
  });
  lastConfig = config;
  session = null;
  saveSession();
  renderResult(config, log);
  window.scrollTo(0, 0);
  announce("game_shot_match.mp3", "Game shot, and the match!");
}

// Knopf oben links: ohne Würfe oder nach dem Ende sofort zurück
export async function abortCricket() {
  if (loadSession()?.log.length) {
    clearTimeout(botTimeout); // der DartBot wartet, solange gefragt wird
    const confirmed = await askConfirm(
      t("Match abbrechen? Der Spielstand geht verloren."),
      t("Match abbrechen"),
      t("Weiterspielen"),
    );
    if (!confirmed) return scheduleBot();
  }
  session = null;
  saveSession();
  stopCaller();
  window.showView("view-games");
}

container.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  unlockAudioContext();
  const { field, marks } = button.dataset;
  if ("again" in button.dataset) return startCricket(lastConfig);
  if ("close" in button.dataset) return window.showView("view-games");
  if (!session) return;

  if (field) {
    throwDart(dartCode(Number(field), Number(marks) || multiplier));
  } else if ("miss" in button.dataset) {
    throwDart(0);
  } else if (button.dataset.multiplier) {
    multiplier = Number(button.dataset.multiplier);
    render();
  } else if ("undo" in button.dataset) {
    undoDart();
  }
});
