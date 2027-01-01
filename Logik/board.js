// --- EIGENES BOARD (AUTO-SCORING) ---
// Ein Raspberry Pi mit Kameras erkennt die Darts und schreibt sie nach Firebase.
// Er meldet sich anonym an und kennt weder Konto noch Passwort. Verbunden wird
// er einmalig über einen Code, den er im Heimnetz anzeigt.
//
// board_codes/{code}: ID des Boards, nur solange es nicht verbunden ist
// boards/{id}/code: derselbe Code, nur für das Board lesbar
// boards/{id}/link: { owner, code, reset }, reset = „Board ist leer“
// boards/{id}/live: { visit, darts, lastVisit, lastDarts, status, cams, at }
// users/{uid}/board: ID des eigenen Boards
import { db, ref, get, update, set, onValue } from "./config.js";
import { esc, toast, askConfirm } from "./ui.js";
import { isOnline, onConnectionChange } from "./online.js";
import { t } from "./i18n.js";

const CODE_LENGTH = 6;
const SILENT_MS = 50000; // das Board meldet sich alle 20 Sekunden

let uid = null;
let boardId = null;
let live = null;
let lastSeen = 0;
let stopLive = null;
let isWakeWanted = false;
let wakeLock = null;
const listeners = [];

const page = document.getElementById("board-content");

export const hasBoard = () => !!boardId;
export const boardLive = () => live;
export const isBoardOnline = () =>
  !!live && isOnline() && Date.now() - lastSeen < SILENT_MS;

// Ruft callback auf, wenn sich am Board oder an der Verbindung etwas ändert
export function onBoardChange(callback) {
  listeners.push(callback);
}

// --- BOARD ALS STANDARD IM MATCH ---
// Solange das Board erreichbar ist, beginnt jedes Match mit der Eingabe „Board“.
// Wer selbst auf „Punkte“ oder „Darts“ wechselt, bleibt beim Ziffernblock, bis er
// „Board“ wählt oder das Board neu eingeschaltet wurde.
const offKey = () => `fc_board_off_${uid}`;

export function setBoardDefault(isOn) {
  if (isOn) localStorage.removeItem(offKey());
  else localStorage.setItem(offKey(), String(live?.visit ?? 0));
}

export function isBoardDefault() {
  if (!isBoardOnline()) return false;
  const off = localStorage.getItem(offKey());
  if (off === null) return true;
  // Nach dem Einschalten zählt das Board ab der Uhrzeit, also viel höher
  const gap = live.visit - Number(off);
  if (gap < 1000 && (gap <= 0 || live.lastVisit)) return false;
  setBoardDefault(true);
  return true;
}

// --- PUNKTE ABZIEHEN ---
// "visit": wie im Turnier erst mit der Aufnahme, "dart": sofort nach jedem Dart.
// Gilt pro Gerät.
const COUNT_KEY = "fc_board_count";
export const countsEachDart = () => localStorage.getItem(COUNT_KEY) === "dart";

const COUNT_OPTIONS = {
  visit: [t("Nach der Aufnahme"), t("Du rechnest selbst, abgezogen wird beim Ziehen")],
  dart: [t("Nach jedem Dart"), t("Dein Rest und der Checkout-Weg stimmen sofort")],
};

function countOptions() {
  const chosen = countsEachDart() ? "dart" : "visit";
  const rows = Object.entries(COUNT_OPTIONS).map(
    ([id, [title, detail]]) => `
    <button type="button" class="set-row" role="radio" data-count="${id}" aria-checked="${id === chosen}">
      <span class="set-text"><b>${title}</b><span class="st-label">${detail}</span></span>
      <i class="set-check"></i>
    </button>`,
  );
  return `<h3>${t("Punkte abziehen")}</h3>
    <div class="st-card set-list" role="radiogroup" aria-label="${t("Punkte abziehen")}">${rows.join("")}</div>`;
}

let wasOnline = false; // zuletzt angezeigter Zustand

function changed() {
  wasOnline = isBoardOnline();
  if (document.getElementById("view-board").classList.contains("active")) {
    render();
  }
  listeners.forEach((callback) => callback());
}

// Nach dem Anmelden, aufgerufen von app.js
export function startBoard(userId) {
  uid = userId;
  onValue(
    ref(db, `users/${uid}/board`),
    (snap) => connect(snap.val()),
    (error) => console.warn("Board konnte nicht geladen werden:", error),
  );
}

function connect(id) {
  if (id === boardId) return;
  stopLive?.();
  stopLive = null;
  boardId = id;
  live = null;
  lastSeen = 0;
  if (id) {
    stopLive = onValue(
      ref(db, `boards/${id}/live`),
      (snap) => {
        const next = snap.val();
        // Beim ersten Mal kann der Eintrag alt sein, danach kam er gerade an
        if (next?.at !== live?.at) {
          lastSeen = live ? Date.now() : Math.min(Date.now(), next?.at ?? 0);
        }
        live = next;
        changed();
      },
      (error) => {
        console.warn("Board nicht lesbar:", error);
        live = null;
        changed();
      },
    );
  }
  changed();
}

setInterval(() => {
  if (isBoardOnline() !== wasOnline) changed();
}, 2000);
onConnectionChange(changed);

function requireOnline() {
  if (isOnline()) return true;
  toast(t("Dafür brauchst du eine Internetverbindung."), "error");
  return false;
}

function failed(error) {
  console.error("Board:", error);
  toast(t("Das hat nicht geklappt. Versuche es noch einmal."), "error");
}

async function pair(input) {
  const code = input.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length !== CODE_LENGTH) {
    toast(t("Der Code hat 6 Zeichen, zum Beispiel K7M-4RP."), "error");
    return;
  }
  if (!requireOnline()) return;
  try {
    const id = (await get(ref(db, `board_codes/${code}`))).val();
    if (!id) {
      toast(t("Diesen Code gibt es nicht. Zeigt das Board noch denselben?"), "error");
      return;
    }
    await set(ref(db, `boards/${id}/link`), { owner: uid, code });
    await set(ref(db, `users/${uid}/board`), id);
    setBoardDefault(true);
    toast(t("Board verbunden!"));
  } catch (error) {
    failed(error);
  }
}

async function unpair() {
  if (!requireOnline()) return;
  const confirmed = await askConfirm(
    t("Verbindung zum Board wirklich trennen?"),
    t("Trennen"),
    t("Abbrechen"),
  );
  if (!confirmed) return;
  try {
    // Hat das Board die Verbindung schon gelöst, ist nur noch der Verweis da
    await set(ref(db, `boards/${boardId}/link`), null).catch(() => {});
    await set(ref(db, `users/${uid}/board`), null);
    toast(t("Verbindung getrennt."));
  } catch (error) {
    failed(error);
  }
}

// Das Board merkt sich das jetzige Bild als leer
export async function resetBoard() {
  if (!boardId || !requireOnline()) return;
  const confirmed = await askConfirm(
    t("Steckt wirklich kein Dart mehr im Board?"),
    t("Board ist leer"),
    t("Abbrechen"),
  );
  if (!confirmed) return;
  try {
    await update(ref(db, `boards/${boardId}/link`), { reset: Date.now() });
    toast(t("Das Board beginnt neu."));
  } catch (error) {
    failed(error);
  }
}

// --- BILDSCHIRM ANLASSEN ---
// Mit dem Board tippt niemand mehr, sonst ginge das Handy im Match aus
export async function keepAwake(isOn) {
  isWakeWanted = isOn;
  if (!isOn) {
    wakeLock?.release().catch(() => {});
    wakeLock = null;
    return;
  }
  if (wakeLock || document.hidden || !navigator.wakeLock) return;
  try {
    const lock = await navigator.wakeLock.request("screen");
    if (!isWakeWanted || wakeLock) {
      lock.release().catch(() => {});
      return;
    }
    wakeLock = lock;
    lock.addEventListener("release", () => {
      if (wakeLock === lock) wakeLock = null;
    });
  } catch (error) {
    console.warn("Bildschirm bleibt nicht an:", error);
  }
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && isWakeWanted) keepAwake(true);
});

// --- SEITE „MEIN BOARD“ ---
const STATUS = {
  start: t("startet"),
  ready: t("leer, bereit"),
  darts: t("Darts stecken"),
  hand: t("Hand im Bild"),
  clear: t("bitte leeren"),
  error: t("Kamera fehlt"),
};
export const boardStatus = () => live?.status;

function render() {
  if (!boardId) {
    // Beim Tippen nicht neu zeichnen, sonst ist die Eingabe weg
    if (page.querySelector("form")) return;
    page.innerHTML = `
      <form class="st-card">
        <label for="board-input">${t("Board verbinden")}</label>
        <p class="st-label">${t("Der Code steht auf der Seite deines Raspberry Pi im Heimnetz.")}</p>
        <input type="text" id="board-input" placeholder="${t("Code eingeben")}" maxlength="9" autocomplete="off" autocapitalize="characters" spellcheck="false" />
        <button type="submit" class="primary-gold-btn">${t("Verbinden")}</button>
      </form>
      <div class="st-card st-label">${t("Für das Auto-Scoring brauchst du einen Raspberry Pi mit Kameras an deinem Board.")}</div>`;
    return;
  }
  const online = isBoardOnline();
  const row = (label, value) =>
    `<div class="board-row"><span>${label}</span><b>${esc(value)}</b></div>`;
  page.innerHTML = `
    <div class="st-card">
      <div class="board-state ${online ? "is-on" : ""}"><i></i><b>${online ? t("Verbunden") : t("Nicht erreichbar")}</b></div>
      ${row(t("Kameras"), online ? t("{0} von 3", Number(live.cams) || 0) : "–")}
      ${row("Board", online ? (STATUS[live.status] ?? "–") : "–")}
      ${row(t("Übernehmen"), t("beim Ziehen der Darts"))}
    </div>
    ${countOptions()}
    ${
      online
        ? `<div class="st-card st-label">${t("Im Match ist „Board“ von selbst eingestellt. Umschalten kannst du links neben dem Eingabefeld.")}</div>`
        : `<div class="st-card st-label">${isOnline() ? t("Ist der Raspberry Pi eingeschaltet und im WLAN? Nach dem Einschalten braucht er etwa eine Minute.") : t("Dein Gerät hat gerade kein Internet.")}</div>`
    }
    <button type="button" class="board-btn" data-reset ${online ? "" : "disabled"}>${t("Board ist leer")}</button>
    <button type="button" class="board-btn is-quiet" data-unpair>${t("Verbindung trennen")}</button>`;
}

export function openBoard() {
  render();
}

page.addEventListener("submit", (event) => {
  event.preventDefault();
  pair(document.getElementById("board-input"));
});
page.addEventListener("click", (event) => {
  if (event.target.closest("[data-reset]")) resetBoard();
  else if (event.target.closest("[data-unpair]")) unpair();
  const option = event.target.closest("[data-count]");
  if (option) {
    localStorage.setItem(COUNT_KEY, option.dataset.count);
    render();
  }
});
