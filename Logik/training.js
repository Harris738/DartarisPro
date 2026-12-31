// --- TRAININGSMODI ---
// Reine Regeln ohne Oberfläche und Datenbank. Ein Durchgang ist eine Liste von
// Eingaben (log), der Stand wird daraus jedes Mal neu berechnet.

import { t } from "./i18n.js";

// 1 bis 20, danach Bull (25)
export const FIELDS = [...Array.from({ length: 20 }, (_, i) => i + 1), 25];

// atc: eine Eingabe pro Dart, 1 = Treffer, 0 = daneben
// doubles: eine Eingabe pro Feld, Zahl der Treffer mit drei Darts
export const TRAININGS = {
  atc: { label: "Around the Clock" },
  doubles: { label: t("Doppeltraining") },
};

export const isTraining = (match) => match.mode in TRAININGS;

export function fieldLabel(mode, field) {
  if (field === 25) return "Bull";
  return mode === "doubles" ? `D${field}` : String(field);
}

// Stand eines Durchgangs. fields enthält alle Felder, auf die geworfen wurde.
export function trainingState(mode, log) {
  const fields = [];
  if (mode === "doubles") {
    log.forEach((hits, i) => fields.push({ field: FIELDS[i], hits, darts: 3 }));
  } else {
    let current = null;
    log.forEach((hit) => {
      if (!current) {
        current = { field: FIELDS[fields.length], hits: 0, darts: 0 };
        fields.push(current);
      }
      current.darts++;
      if (hit) {
        current.hits = 1;
        current = null;
      }
    });
  }
  const completed =
    mode === "doubles" ? log.length : log.filter(Boolean).length;
  return {
    fields,
    completed,
    target: FIELDS[completed] ?? null,
    done: completed >= FIELDS.length,
    hits: fields.reduce((sum, f) => sum + f.hits, 0),
    darts: fields.reduce((sum, f) => sum + f.darts, 0),
  };
}

// Eintrag für user_stats
export function trainingEntry(uid, player, mode, log) {
  const { hits, darts } = trainingState(mode, log);
  return {
    v: 3,
    uid,
    mode,
    name: TRAININGS[mode].label,
    players: [player],
    hits,
    darts,
    createdAt: Date.now(),
    log: log.join(""),
  };
}

const matchFields = (match) =>
  match.log ? trainingState(match.mode, [...match.log].map(Number)).fields : [];

// Alle Durchgänge eines Modus zusammen, mit Treffern und Darts je Feld
export function summarizeTraining(matches) {
  const sum = (key) => matches.reduce((total, m) => total + m[key], 0);
  const fields = FIELDS.map((field) => ({ field, hits: 0, darts: 0 }));
  matches.flatMap(matchFields).forEach(({ field, hits, darts }) => {
    const total = fields[FIELDS.indexOf(field)];
    total.hits += hits;
    total.darts += darts;
  });
  return {
    count: matches.length,
    hits: sum("hits"),
    darts: sum("darts"),
    fewestDarts: Math.min(...matches.map((m) => m.darts)),
    bestQuote: Math.max(...matches.map((m) => m.hits / m.darts)),
    fields,
  };
}
