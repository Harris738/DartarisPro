import { dartsVisit } from "./game.js";
import { toast } from "./ui.js";
import {
  createDart,
  createVisit,
  visitDarts,
  visitEntries,
  waitsForOk,
  syncVisit,
  commitVisit,
  undoVisitDarts,
  setVisitDart,
  removeVisitDart,
  countMissedDoubles,
} from "./board-input.js";
import { describeVisit } from "./board-stats.js";
import {
  hasBoard,
  boardLive,
  boardStatus,
  isBoardOnline,
  onBoardChange,
  resetBoard,
  isBoardDefault,
  setBoardDefault,
  countsEachDart,
  keepAwake,
} from "./board.js";
import { t } from "./i18n.js";

// --- EINGABE IM COUNTER: PUNKTE, EINZELNE DARTS ODER EIGENES BOARD ---
// Hier liegt nur die Eingabe. Aus drei Darts wird eine Aufnahme mit ihrer
// Gesamtpunktzahl, der Ablauf danach ist derselbe wie beim Ziffernblock.

const arena = document.getElementById("counter-arena");
const pad = document.getElementById("dart-pad");
const slots = document.getElementById("dart-slots");
const boardDarts = document.getElementById("board-darts"); // groß beim eigenen Board
const menu = document.getElementById("input-menu");
const menuButton = document.getElementById("input-menu-btn");
const segment = pad.querySelector(".dart-seg");

let input = "points"; // oder "darts", "board". Standard ist der Ziffernblock
let darts = []; // { points, isDouble, label }
let multiplier = 1;
let getPlayer = () => null; // { score, outMode } oder null, wenn gesperrt
let onChange = () => {};
let isBusy = () => false; // offene Abfrage zur letzten Aufnahme
let onPulled = () => {}; // Darts gezogen, Aufnahme eintragen
let onClosed = () => {}; // Aufnahme vollständig, die Darts stecken noch
let onRest = () => {}; // Rest nach jedem Dart
let onRender = () => {}; // Eingabe hat sich vielleicht geändert
let canUseBoard = () => true; // Bob's 27 hat eine eigene Eingabe
let isTyping = () => false; // im Ziffernblock steht schon etwas

// Eigenes Board
let visit = createVisit();
let fixing = null; // Stelle des Darts, der gerade geändert wird
let isSyncing = false;
const OFFLINE_MS = 10000; // so lange darf das Board fehlen, bevor es umschaltet
let offlineSince = 0;
let isKept = false; // „Board“ gewählt, obwohl es nicht erreichbar ist

const isBoard = () => input === "board";
export const isDartInput = () => input !== "points";
// Für das gesicherte Match. true steht aus früheren Versionen für "darts".
export const savedInput = () => ({
  dartInput: isBoard() ? "board" : isDartInput(),
  boardDone: visit.done,
});

function render() {
  if (isBoard()) darts = visitDarts(visit);
  arena.classList.toggle("is-darts", isDartInput());
  arena.classList.toggle("is-board", isBoard());
  arena.classList.toggle("is-fixing", isBoard() && fixing !== null);
  menu.querySelectorAll("button").forEach((button) => {
    button.setAttribute("aria-pressed", button.dataset.input === input);
  });
  menu.querySelector('[data-input="board"]').hidden = !hasBoard() && !isBoard();
  segment.querySelectorAll("button").forEach((button) => {
    const isActive = Number(button.dataset.multiplier) === multiplier;
    button.setAttribute("aria-pressed", isActive);
  });
  [slots, boardDarts].forEach((row) =>
    row.querySelectorAll("i").forEach((slot, i) => {
      slot.innerText = darts[i]?.label ?? "–";
      slot.classList.toggle("is-empty", !darts[i]);
    }),
  );
  slots.querySelector("b").innerText = darts.reduce((sum, d) => sum + d.points, 0);
  const player = getPlayer();
  const isClosed = player && dartsVisit(player, darts).state !== "open";
  pad.classList.toggle("is-full", !!isClosed && !isBoard());
  if (isBoard()) renderBoard(player);
  if (player) showRest(player);
  if (player && isBoard()) reportClosed(player);
  onRender();
}

// Was der Mitspieler auf seinem Gerät sieht, null beim Ziffernblock.
// Wird eine alte Aufnahme geändert, gilt das wie getippt: ohne neue Ansage.
export function shownDarts() {
  if (!isDartInput()) return null;
  return {
    input: isBoard() && !waitsForOk(visit) ? "b" : "d",
    labels: darts.map((dart) => dart.label),
  };
}

// Am eigenen Board stecken noch Darts, obwohl der andere dran ist
export const mustPull = () => isBoard() && !!boardLive()?.darts;

// „Nach jedem Dart“: Der Rest auf der Karte sinkt schon, solange die Darts stecken
function showRest(player) {
  if (!isBoard() || !countsEachDart() || darts.length === 0) {
    onRest(null, 3);
    return;
  }
  const { state, visit: result } = dartsVisit(player, darts);
  const rest = state === "bust" ? player.score : player.score - result.s;
  onRest(rest, state === "open" ? 3 - darts.length : 3);
}

// Ansage, sobald alle Darts erkannt sind. Nicht beim Ändern und nicht nach
// Rückgängig, dort kommt sie wie bisher mit OK.
function reportClosed(player) {
  if (darts.length === 0) return onClosed(null);
  if (fixing !== null || waitsForOk(visit) || isBusy() || !isArenaShown()) return;
  const { state, visit: result } = dartsVisit(player, darts);
  if (state !== "open") onClosed(result);
}

function closeFix() {
  fixing = null;
  multiplier = 1;
}

export function clearDarts() {
  darts = [];
  visit.entries = [];
  closeFix();
  render();
}

// Vor dem Eintragen einer Aufnahme
export function commitDarts() {
  if (getPlayer()) {
    const live = boardLive();
    if (isBoard()) commitVisit(visit);
    // Von Hand eingetragen, während die Darts noch stecken
    else visit = createVisit(live?.darts ? live.visit : visit.done);
  }
  clearDarts();
}

// Nach dem Zurücknehmen
export function undoDarts() {
  clearDarts();
  if (isBoard()) undoVisitDarts(visit, boardLive());
  render();
}

// Sperrt die Tasten, solange der DartBot wirft
export function setDartPadLocked(isLocked) {
  pad.classList.toggle("is-waiting", isLocked);
  if (isLocked) closeFix();
  syncBoard();
}

// value: "points", "darts", "board" oder der Wert aus savedInput()
export function setDartInput(value, boardDone = visit.done) {
  if (typeof value !== "string") value = value ? "darts" : "points";
  input = value;
  isKept = false;
  offlineSince = 0;
  visit = createVisit(boardDone);
  closeMenu();
  clearDarts();
  syncBoard();
}

// Womit ein neues Match beginnt
export const defaultInput = () => (isBoardDefault() ? "board" : "points");

export function initDartInput(options) {
  ({ getPlayer, onChange, isBusy, onPulled, onClosed, onRest, onRender, canUseBoard, isTyping } = options);
  render();
}

function addDart({ field, marks }) {
  const player = getPlayer();
  const dart = createDart(Number(field), Number(marks) || multiplier);
  if (isBoard()) {
    if (!player || fixing === null) return;
    setVisitDart(visit, fixing, dart);
    closeFix();
    render();
    return;
  }
  // Nach drei Darts, einem Check oder Überwerfen ist die Aufnahme zu Ende
  if (!player || dartsVisit(player, darts).state !== "open") return;
  darts.push(dart);
  multiplier = 1;
  render();
}

export function removeDart() {
  if (isBoard()) {
    if (fixing === null) return;
    removeVisitDart(visit, fixing);
    closeFix();
  }
  darts.pop();
  multiplier = 1;
  render();
}

// Die eingegebene Aufnahme, oder null, solange noch Darts fehlen
export function readDarts() {
  const player = getPlayer();
  if (!player) return null;
  let result = dartsVisit(player, darts);
  if (isBoard()) {
    // Was nicht steckt, ging daneben oder ist abgeprallt
    const thrown = [...darts];
    while (result.state === "open") {
      thrown.push(createDart(0, 1));
      result = dartsVisit(player, thrown);
    }
    // Hier ist jeder Dart bekannt, deshalb wird nicht nachgefragt
    result.missed = countMissedDoubles(player.score, thrown);
    // Lage und Korrekturen für die Statistik
    result.visit.t = describeVisit(visitEntries(visit), {
      misses: thrown.length - darts.length,
      canMiss: isBoardOnline() && !visit.isBlind,
      now: Date.now(),
    });
  }
  if (result.state === "open") {
    const open = 3 - darts.length;
    toast(
      t("Noch {0} offen. Bei einem Fehlwurf auf „Daneben“ tippen.", open === 1 ? t("1 Dart") : t("{0} Darts", open)),
    );
    return null;
  }
  return result;
}

pad.addEventListener("click", (event) => {
  const { dataset } = event.target.closest("button") ?? {};
  if (!dataset) return;
  if (dataset.multiplier) {
    multiplier = Number(dataset.multiplier);
    render();
  } else if ("remove" in dataset) removeDart();
  else if (dataset.field) addDart(dataset);
});

// --- EIGENES BOARD ---
const boardView = document.getElementById("board-view");
const nextText = document.getElementById("board-next");
const hint = document.getElementById("board-hint");

const MESSAGES = {
  ignored: t("Diese Aufnahme zählt nicht, du warst noch nicht dran."),
  lost: t("Eine Aufnahme kam nicht an. Bitte prüfe den Punktestand."),
};

// Schaltet um, wenn das Board dazukommt oder ausgeschaltet wird, aber nie
// mitten in einer Aufnahme. visit bleibt dabei stehen: Kommt das Board nach
// einer kurzen Störung zurück, zählt die gezogene Aufnahme trotzdem.
function followBoard() {
  if (!window.hasActiveMatch?.() || !canUseBoard() || isBusy()) return;
  if (!isBoard()) {
    const isEmpty = darts.length === 0 && !isTyping();
    if (!isEmpty || !isBoardDefault() || boardLive().darts) return;
    input = "board";
  } else {
    if (isBoardOnline()) {
      offlineSince = 0;
      isKept = false;
      return;
    }
    offlineSince ||= Date.now();
    if (isKept || visit.entries.length > 0 || fixing !== null) return;
    if (Date.now() - offlineSince < OFFLINE_MS) return;
    input = "points";
    if (isArenaShown()) toast(t("Board nicht erreichbar, weiter mit „Punkte“."));
  }
  offlineSince = 0;
  closeMenu();
  onChange();
}

function syncBoard() {
  if (isSyncing) return;
  followBoard();
  if (isBoard()) {
    const wasDone = visit.done;
    const message = syncVisit(visit, boardLive(), {
      isOwnTurn: !!getPlayer(),
      isBusy: isBusy(),
      book: () => {
        closeFix();
        render(); // readDarts nimmt die gezeigten Darts
        onPulled();
      },
    });
    if (message && window.hasActiveMatch?.()) toast(MESSAGES[message], "error");
    if (visit.done !== wasDone) onChange();
  }
  keepAwake(isBoard() && !!window.hasActiveMatch?.() && isArenaShown());
  render();
}
const isArenaShown = () => arena.style.display !== "none";

// Arena verlassen: Der Bildschirm darf wieder ausgehen
export const pauseBoard = () => keepAwake(false);

function boardText(player) {
  const live = boardLive();
  const isStuck = !!live?.darts;
  if (!player) {
    return isStuck ? t("Zieh deine Darts") : t("Gleich geht es weiter");
  }
  const { state } = dartsVisit(player, darts);
  if (waitsForOk(visit)) return t("Aufnahme prüfen und auf OK tippen");
  if (!isBoardOnline()) return t("Darts selbst antippen, dann OK");
  if (boardStatus() === "clear") return t("Bitte alle Darts ziehen");
  if (isStuck && visit.done === live.visit) return t("Zieh die Darts");
  if (state !== "open") return t("Bitte Darts entfernen");
  return darts.length ? t("Wirf den nächsten Dart") : t("Wirf deinen ersten Dart");
}

function renderBoard(player) {
  const online = isBoardOnline();
  const status = boardView.querySelector(".board-state");
  status.classList.toggle("is-on", online);
  status.querySelector("span").innerText = online
    ? t("Board verbunden")
    : t("Board nicht erreichbar");
  boardDarts.querySelectorAll("i").forEach((slot, i) => {
    slot.classList.toggle("is-long", darts[i]?.label.length > 3);
    slot.classList.toggle("is-ring", /^[DTB]/.test(darts[i]?.label ?? ""));
  });
  nextText.innerText = boardText(player);
  const isClosed = player && dartsVisit(player, darts).state !== "open";
  nextText.classList.toggle("is-ready", !!isClosed || waitsForOk(visit));

  // Erkennt das Board noch Darts, obwohl keine stecken, hilft nur ein Neubeginn
  const needsReset =
    online &&
    (boardStatus() === "clear" ||
      (!!boardLive().darts && visit.done === boardLive().visit));
  hint.toggleAttribute("data-reset", needsReset);
  if (needsReset) hint.innerText = t("Es steckt keiner mehr? Hier tippen.");
  else if (!player) hint.innerText = "";
  else if (darts.length) {
    hint.innerText = t("Falsch erkannt? Auf den Dart tippen.");
  } else hint.innerText = t("Alle daneben? Dann auf OK tippen.");
  document.getElementById("board-fix").innerText =
    fixing !== null && fixing < darts.length
      ? t("Dart {0} ändern, {1} war falsch", fixing + 1, darts[fixing].label)
      : t("Dart {0} eintragen", darts.length + 1);
}

function fixDart(event) {
  const slot = event.target.closest("i");
  if (!isBoard() || !slot || !getPlayer() || isBusy()) return;
  const index = [...slot.parentElement.querySelectorAll("i")].indexOf(slot);
  const position = Math.min(index, darts.length);
  fixing = fixing === position ? null : position;
  multiplier = 1;
  render();
}
slots.addEventListener("click", fixDart);
boardDarts.addEventListener("click", fixDart);

hint.addEventListener("click", () => {
  if (hint.hasAttribute("data-reset")) resetBoard();
});

onBoardChange(syncBoard);
setInterval(() => {
  if (isBoard() && !isBoardOnline() && !document.hidden) syncBoard();
}, 2000);
// Zurück aus einer anderen App braucht die Verbindung einen Moment
document.addEventListener("visibilitychange", () => (offlineSince = 0));

// --- AUSWAHLMENÜ ---
function toggleMenu(isOpen) {
  menu.hidden = !isOpen;
  menuButton.setAttribute("aria-expanded", isOpen);
}
const closeMenu = () => toggleMenu(false);

menuButton.addEventListener("click", () => toggleMenu(menu.hidden));
menu.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const value = button.dataset.input;
  if (value === input) return closeMenu();
  setBoardDefault(value === "board"); // zuerst, sonst schaltet followBoard zurück
  setDartInput(value);
  isKept = value === "board" && !isBoardOnline();
  onChange();
});
// Tippen daneben schließt das Menü. Spieltasten melden sich schon beim Berühren.
document.addEventListener("click", (event) => {
  if (!menu.hidden && !event.target.closest("#input-menu, #input-menu-btn")) {
    closeMenu();
  }
});
