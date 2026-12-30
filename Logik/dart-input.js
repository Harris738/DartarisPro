import { dartsVisit } from "./game.js";
import { toast } from "./ui.js";
import {
  NUMBERS,
  createDart,
  createVisit,
  visitDarts,
  waitsForOk,
  syncVisit,
  commitVisit,
  undoVisitDarts,
  setVisitDart,
  removeVisitDart,
  dartPosition,
} from "./board-input.js";
import {
  hasBoard,
  boardLive,
  boardStatus,
  isBoardOnline,
  onBoardChange,
  resetBoard,
  keepAwake,
} from "./board.js";

// --- EINGABE IM COUNTER: PUNKTE, EINZELNE DARTS ODER EIGENES BOARD ---
// Hier liegt nur die Eingabe. Aus drei Darts wird eine Aufnahme mit ihrer
// Gesamtpunktzahl, der Ablauf danach ist derselbe wie beim Ziffernblock.

const arena = document.getElementById("counter-arena");
const pad = document.getElementById("dart-pad");
const slots = document.getElementById("dart-slots");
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

// Eigenes Board
let visit = createVisit();
let fixing = null; // Stelle des Darts, der gerade geändert wird
let isSyncing = false;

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
  slots.querySelectorAll("i").forEach((slot, i) => {
    slot.innerText = darts[i]?.label ?? "–";
    slot.classList.toggle("is-empty", !darts[i]);
  });
  slots.querySelector("b").innerText = darts.reduce((sum, d) => sum + d.points, 0);
  const player = getPlayer();
  const isClosed = player && dartsVisit(player, darts).state !== "open";
  pad.classList.toggle("is-full", !!isClosed && !isBoard());
  if (isBoard()) renderBoard(player);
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
    else if (live?.darts) visit.done = live.visit;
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
  visit = createVisit(boardDone);
  closeMenu();
  clearDarts();
  syncBoard();
}

export function initDartInput(options) {
  ({ getPlayer, onChange, isBusy, onPulled } = options);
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
  }
  if (result.state === "open") {
    const open = 3 - darts.length;
    toast(
      `Noch ${open === 1 ? "1 Dart" : `${open} Darts`} offen. Bei einem Fehlwurf auf „Daneben“ tippen.`,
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
  ignored: "Diese Aufnahme zählt nicht, du warst noch nicht dran.",
  lost: "Eine Aufnahme kam nicht an. Bitte prüfe den Punktestand.",
};

function syncBoard() {
  if (isSyncing) return;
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

const point = (radius, angle) =>
  `${(radius * Math.sin(angle)).toFixed(1)} ${(-radius * Math.cos(angle)).toFixed(1)}`;

function segmentPath(inner, outer, i, color) {
  const from = ((i - 0.5) * Math.PI) / 10;
  const to = ((i + 0.5) * Math.PI) / 10;
  return `<path d="M${point(inner, from)}L${point(outer, from)}A${outer} ${outer} 0 0 1 ${point(outer, to)}L${point(inner, to)}A${inner} ${inner} 0 0 0 ${point(inner, from)}" fill="${color}"/>`;
}

const BOARD_FACE = NUMBERS.map((number, i) => {
  const area = i % 2 ? "#d9cda9" : "#1d1a15";
  const ring = i % 2 ? "#7b5f22" : "#c79b3f";
  const [x, y] = point(186, (i * Math.PI) / 10).split(" ");
  return (
    segmentPath(16, 99, i, area) +
    segmentPath(99, 107, i, ring) +
    segmentPath(107, 162, i, area) +
    segmentPath(162, 170, i, ring) +
    `<text x="${x}" y="${Number(y) + 7}" font-size="20" font-weight="600" fill="#a59c86">${number}</text>`
  );
}).join("");
boardView.querySelector("svg").innerHTML =
  `<g stroke="#0c0b09" stroke-width=".8">${BOARD_FACE}<circle r="16" fill="#7b5f22"/><circle r="6.5" fill="#f0c860"/></g><g data-darts></g>`;

function boardMarks() {
  return darts
    .map((dart, i) => {
      const place = dartPosition(dart);
      if (!place) return "";
      // Darts neben der Scheibe bleiben am Rand sichtbar
      const scale = Math.min(1, 185 / (Math.hypot(...place) || 1));
      const [x, y] = place.map((value) => (value * scale).toFixed(1));
      return `<circle cx="${x}" cy="${-y}" r="12" fill="#fff" stroke="#0c0b09" stroke-width="3"/><text x="${x}" y="${6 - y}" font-size="17" font-weight="700" fill="#111">${i + 1}</text>`;
    })
    .join("");
}

function boardText(player) {
  const live = boardLive();
  const isStuck = !!live?.darts;
  if (!player) {
    return isStuck ? "Zieh deine Darts" : "Gleich geht es weiter";
  }
  const { state, visit: result } = dartsVisit(player, darts);
  if (waitsForOk(visit)) return "Aufnahme prüfen und auf OK tippen";
  if (!isBoardOnline()) return "Darts selbst antippen, dann OK";
  if (boardStatus() === "clear") return "Bitte alle Darts ziehen";
  if (isStuck && visit.done === live.visit) return "Zieh die Darts";
  if (state === "finish") return `Check! Zieh die Darts, um ${result.s} zu übernehmen`;
  if (state === "bust") return "Überworfen! Zieh die Darts";
  if (state === "score") return `Zieh die Darts, um ${result.s} zu übernehmen`;
  return darts.length ? "Wirf den nächsten Dart" : "Wirf deinen ersten Dart";
}

function renderBoard(player) {
  const online = isBoardOnline();
  const status = boardView.querySelector(".board-state");
  status.classList.toggle("is-on", online);
  status.querySelector("span").innerText = online
    ? "Board verbunden"
    : "Board nicht erreichbar";
  boardView.querySelector("[data-darts]").innerHTML = boardMarks();
  nextText.innerText = boardText(player);
  const isClosed = player && dartsVisit(player, darts).state !== "open";
  nextText.classList.toggle("is-ready", !!isClosed || waitsForOk(visit));

  // Erkennt das Board noch Darts, obwohl keine stecken, hilft nur ein Neubeginn
  const needsReset =
    online &&
    (boardStatus() === "clear" ||
      (!!boardLive().darts && visit.done === boardLive().visit));
  hint.toggleAttribute("data-reset", needsReset);
  if (needsReset) hint.innerText = "Es steckt keiner mehr? Hier tippen.";
  else if (!player) hint.innerText = "";
  else if (darts.length) {
    hint.innerText = "Falsch erkannt? Oben auf den Dart tippen.";
  } else hint.innerText = "Alle daneben? Dann auf OK tippen.";
  document.getElementById("board-fix").innerText =
    fixing !== null && fixing < darts.length
      ? `Dart ${fixing + 1} ändern, ${darts[fixing].label} war falsch`
      : `Dart ${darts.length + 1} eintragen`;
}

slots.addEventListener("click", (event) => {
  const slot = event.target.closest("i");
  if (!isBoard() || !slot || !getPlayer() || isBusy()) return;
  const index = [...slots.querySelectorAll("i")].indexOf(slot);
  const position = Math.min(index, darts.length);
  fixing = fixing === position ? null : position;
  multiplier = 1;
  render();
});

hint.addEventListener("click", () => {
  if (hint.hasAttribute("data-reset")) resetBoard();
});

onBoardChange(syncBoard);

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
  setDartInput(value);
  onChange();
});
// Tippen daneben schließt das Menü. Spieltasten melden sich schon beim Berühren.
document.addEventListener("click", (event) => {
  if (!menu.hidden && !event.target.closest("#input-menu, #input-menu-btn")) {
    closeMenu();
  }
});
