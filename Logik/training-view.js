// --- TRAINING SPIELEN ---
// Ansicht für Around the Clock und Doppeltraining. Der laufende Durchgang liegt
// auf dem Gerät und lässt sich nach dem Schließen der App fortsetzen.
import { currentUser } from "./auth.js";
import { askConfirm } from "./ui.js";
import { queueMatch } from "./outbox.js";
import {
  FIELDS,
  TRAININGS,
  fieldLabel,
  trainingState,
  trainingEntry,
} from "./training.js";
import { t } from "./i18n.js";

const container = document.getElementById("training-content");
const storageKey = (uid) => `fc_training_${uid}`;

let session = null; // { mode, log }
let sessionUid = null;

// Laufender Durchgang des angemeldeten Nutzers oder null
function loadSession() {
  if (!currentUser) return null;
  if (sessionUid !== currentUser.uid) {
    sessionUid = currentUser.uid;
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey(sessionUid)));
      session = saved && saved.mode in TRAININGS ? saved : null;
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
    console.warn("Training konnte nicht zwischengespeichert werden:", error);
  }
}

export const hasActiveTraining = () => loadSession() !== null;

// Text für die Kachel auf dem Dashboard
export function trainingStatus() {
  if (!loadSession()) return null;
  const { completed } = trainingState(session.mode, session.log);
  return t("{0} • {1} von {2}", TRAININGS[session.mode].label, completed, FIELDS.length);
}

// --- FELDER ALS RASTER ---
// cells: { label, value, share } mit share von 0 bis 1, null ohne Würfe
export const fieldGrid = (cells) => `
  <div class="tr-grid">
    ${cells
      .map(({ label, value, share }) => {
        const level = share === null ? "none" : Math.ceil(share * 3);
        return `<div class="tr-cell level-${level}">${label}<b>${value}</b></div>`;
      })
      .join("")}
  </div>`;

// Raster für einen einzelnen Durchgang
export function sessionGrid(mode, log) {
  const { fields } = trainingState(mode, log);
  return fieldGrid(
    FIELDS.map((field, i) => {
      const played = fields[i];
      const label = fieldLabel(mode, field);
      if (!played) return { label, value: "–", share: null };
      return {
        label,
        value: mode === "doubles" ? `${played.hits}/3` : played.darts,
        share: played.hits / played.darts,
      };
    }),
  );
}

// --- ANSICHT ---
const quote = (hits, darts) =>
  darts ? t("{0} %", Math.round((hits / darts) * 100)) : "–";

const tile = (label, value) => `
  <div class="st-card">
    <div class="st-label">${label}</div>
    <div class="st-number">${value}</div>
  </div>`;

const progress = (completed) =>
  `<div class="st-bar"><i style="width:${(completed / FIELDS.length) * 100}%"></i></div>`;

const undoButton = (log) =>
  `<button type="button" class="tr-undo" data-undo ${log.length ? "" : "disabled"}>${t("↩ Rückgängig")}</button>`;

function clockView({ log }, state) {
  // Die Darts der laufenden Aufnahme, nach dem dritten Dart noch die letzten drei
  const start = log.length - (log.length % 3 || (log.length ? 3 : 0));
  const darts = log
    .slice(start)
    .map((hit) => `<span class="${hit ? "hit" : ""}">${hit ? t("Treffer|einer") : "–"}</span>`)
    .join("");
  return `
    <div class="st-card">
      <div class="st-label tr-center">${t("Nächstes Ziel")}</div>
      <div class="tr-target">${fieldLabel("atc", state.target)}</div>
      <div class="tr-darts">${darts}</div>
      ${progress(state.completed)}
    </div>
    <div class="tr-buttons two">
      <button type="button" data-input="0">${t("Daneben")}</button>
      <button type="button" data-input="1" class="gold">${t("Treffer|einer")}</button>
    </div>
    ${undoButton(log)}
    <div class="st-tiles">
      ${tile("Darts", state.darts)}
      ${tile(t("Geschafft"), `${state.completed}/${FIELDS.length}`)}
      ${tile(t("Quote"), quote(state.hits, state.darts))}
    </div>`;
}

function doublesView({ log }, state) {
  return `
    <div class="st-card">
      <div class="st-label tr-center">${t("Drei Darts auf")}</div>
      <div class="tr-target">${fieldLabel("doubles", state.target)}</div>
      ${progress(state.completed)}
    </div>
    <div class="st-label tr-question">${t("Wie viele getroffen?")}</div>
    <div class="tr-buttons four">
      ${[0, 1, 2, 3].map((n) => `<button type="button" data-input="${n}" class="${n ? "gold" : ""}">${n}</button>`).join("")}
    </div>
    ${undoButton(log)}
    <div class="st-card">
      <div class="st-row st-label st-heading">
        <span>${t("Treffer pro Feld")}</span><span>${t("gesamt {0}", quote(state.hits, state.darts))}</span>
      </div>
      ${sessionGrid("doubles", log)}
    </div>`;
}

function resultView(mode, log) {
  const { hits, darts } = trainingState(mode, log);
  const isClock = mode === "atc";
  return `
    <div class="st-card tr-center">
      <div class="st-label">${t("Geschafft!")}</div>
      <div class="st-hero">${isClock ? t("{0} Darts", darts) : quote(hits, darts)}</div>
      <div class="st-label">${isClock ? t("Trefferquote {0}", quote(hits, darts)) : t("{0} Treffer mit {1} Darts", hits, darts)}</div>
    </div>
    <div class="st-card">
      <div class="st-label st-heading">${isClock ? t("Darts pro Zahl") : t("Treffer pro Feld")}</div>
      ${sessionGrid(mode, log)}
    </div>
    <div class="tr-buttons two">
      <button type="button" data-close>${t("Fertig")}</button>
      <button type="button" data-again="${mode}" class="gold">${t("Nochmal")}</button>
    </div>`;
}

const setContent = (mode, html) => {
  container.innerHTML = `<h2 class="tr-title">${TRAININGS[mode].label}</h2>${html}`;
};

function render() {
  const state = trainingState(session.mode, session.log);
  setContent(
    session.mode,
    session.mode === "atc"
      ? clockView(session, state)
      : doublesView(session, state),
  );
}

// Wird von showView() aufgerufen
export function openTraining() {
  if (loadSession()) render();
}

window.startTraining = (mode) => {
  if (!currentUser) return;
  loadSession(); // merkt sich den Nutzer
  session = { mode, log: [] };
  saveSession();
  window.showView("view-training");
};

function finish() {
  const { mode, log } = session;
  const player = currentUser.displayName || t("Spieler");
  queueMatch(currentUser.uid, {
    stats: trainingEntry(currentUser.uid, player, mode, log),
  });
  session = null;
  saveSession();
  setContent(mode, resultView(mode, log));
}

// Knopf oben links: ohne Würfe oder nach dem Ende sofort zurück
window.abortTraining = async () => {
  if (loadSession()?.log.length) {
    const confirmed = await askConfirm(
      t("Training abbrechen? Dieser Durchgang wird nicht gespeichert."),
      t("Training abbrechen"),
      t("Weiterspielen"),
    );
    if (!confirmed) return;
  }
  session = null;
  saveSession();
  window.showView("view-games");
};

container.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const { input, again } = button.dataset;
  if (again) return window.startTraining(again);
  if ("close" in button.dataset) return window.showView("view-games");
  if (!session) return;

  if ("undo" in button.dataset) session.log.pop();
  else session.log.push(Number(input));

  if (trainingState(session.mode, session.log).done) return finish();
  saveSession();
  render();
});
