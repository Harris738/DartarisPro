// --- STATISTIKSEITE ---
// Zeichnet die Bereiche Übersicht, Scoring, Doppel, Spiele und Board. Die Werte
// dafür berechnen stats.js, training.js, cricket.js und board-stats.js.
import { esc } from "./ui.js";
import {
  TRAININGS,
  isTraining,
  fieldLabel,
  summarizeTraining,
} from "./training.js";
import { fieldGrid, sessionGrid } from "./training-view.js";
import {
  NUMBERS,
  isCricket,
  isSoloCricket,
  marksPerRound,
  dartsPerLeg,
  replayCricket,
  summarizeCricket,
  summarizeSoloCricket,
} from "./cricket.js";
import { replayMatch121, hostStats121, summarize121, attemptStats } from "./game121.js";
import { safehouseLabel, roundsLabel } from "./game121-view.js";
import {
  doubleLabel,
  replayMatch27,
  playerStats27,
  summarize27,
} from "./bob27.js";
import { signed } from "./bob27-view.js";
import { hasBoard } from "./board.js";
import { summarizeBoard } from "./board-stats.js";
import { drawHeatmap } from "./heatmap.js";
import {
  MODES,
  matchMode,
  isX01Mode,
  is170,
  is121,
  is27,
  isOldMatch,
  inPeriod,
  hasResult,
  countsForBalance,
  replayMatch,
  wonLegDarts,
  doubles,
  summarize,
  summarize170,
  averageTrend,
  formCurve,
  headToHead,
} from "./stats.js";
import { t, decimal, shortDate } from "./i18n.js";

const TABS = [
  ["overview", t("Übersicht")],
  ["scoring", "Scoring"],
  ["doubles", t("Doppel")],
  ["games", t("Spiele")],
];
const BOARD_TAB = ["board", "Board"]; // nur mit eigenem Board
const PERIODS = [
  [30, t("30 Tage")],
  [365, t("12 Monate")],
  [0, t("Alle")],
];
const PAGE_SIZE = 10;
const MIN_DOUBLE_ATTEMPTS = 10; // darunter wäre die Quote reiner Zufall
const MIN_FIELD_DARTS = 9; // so viele Darts braucht ein Feld als bestes Doppel
const MAX_OPEN_LEGS = 3; // längere Matches zeigen ihre Legs erst auf Wunsch

const state = { tab: "overview", days: 0, mode: null };
let shownGames = PAGE_SIZE;
let openGame = null;
let data = { matches: [], profile: {}, loaded: false };
let curve = [];
let heatPositions = []; // Darts in der gezeigten Heatmap
let curveText = String; // Wert der Formkurve als Text
let curveStep = 10; // kleinster Abstand der Linien in der Formkurve

const container = document.getElementById("stats-content");

// --- FORMATIERUNG ---
const num = (value, digits = 1) =>
  value === null || value === undefined
    ? "–"
    : decimal(value, digits);
const percent = (part, total) => {
  if (!total) return "–";
  const value = (part / total) * 100;
  return part > 0 && value < 1 ? t("<1 %") : t("{0} %", Math.round(value));
};
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

const modeName = (match) =>
  MODES.find((mode) => mode.id === matchMode(match)).label;
const playerName = (name) =>
  esc(name.replace(/^DartBot \(Lvl (\d+)\)$/, t("DartBot Stufe $1")));
function opponentName(match) {
  if (isTraining(match)) return TRAININGS[match.mode].label;
  if (isSoloCricket(match)) return t("Cricket solo");
  const opponents = (match.players || []).slice(1);
  if (opponents.length) return opponents.map(playerName).join(", ");
  if (is170(match) || is121(match) || is27(match)) return modeName(match);
  // Ganz alte Matches haben ein Ergebnis, aber keinen Gegner gespeichert
  return /\d+:\d+/.test(match.name || "") ? t("Gegner unbekannt") : "Training";
}

// --- BAUSTEINE ---
const segments = (name, items, active) => `
  <div class="st-seg st-seg-${name}">
    ${items
      .map(
        ([value, label]) =>
          `<button type="button" data-${name}="${value}" aria-pressed="${value === active}">${label}</button>`,
      )
      .join("")}
  </div>`;

const tiles = (items) => `
  <div class="st-tiles">
    ${items
      .map(
        ([label, value]) => `
      <div class="st-card">
        <div class="st-label">${label}</div>
        <div class="st-number">${value ?? "–"}</div>
      </div>`,
      )
      .join("")}
  </div>`;

const bar = (label, text, share) => `
  <div class="st-row st-bar-text"><span>${label}</span><span class="st-label">${text}</span></div>
  <div class="st-bar"><i style="width:${(share * 100).toFixed(1)}%"></i></div>`;

const hint = (text) => `<div class="st-card st-hint">${text}</div>`;

const resultBadge = (match) =>
  hasResult(match)
    ? `<span class="st-badge ${match.won ? "won" : "lost"}">${match.won ? t("Gewonnen") : t("Verloren")}</span>`
    : "";

// --- FORMKURVE ---
const CHART = { width: 320, height: 120, left: 26, right: 8, top: 8, bottom: 8 };

function chartScale() {
  const values = curve.map((p) => p.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  // Höchstens etwa fünf Linien, egal wie weit die Werte auseinanderliegen
  const steps = [1, 2, 10, 20, 50, 100, 200, 500].filter((s) => s >= curveStep);
  const step = steps.find((s) => high - low <= s * 4) || 500;
  const margin = curveStep / 10;
  const bottom = Math.floor((low - margin) / step) * step;
  const min = low < 0 ? bottom : Math.max(0, bottom);
  const max = Math.ceil((high + margin) / step) * step;
  const plotWidth = CHART.width - CHART.left - CHART.right;
  const plotHeight = CHART.height - CHART.top - CHART.bottom;
  return {
    min,
    max,
    step,
    x: (i) => CHART.left + 4 + (i * (plotWidth - 8)) / (curve.length - 1),
    y: (v) => CHART.top + (1 - (v - min) / (max - min)) * plotHeight,
  };
}

function formChart() {
  if (curve.length < 2) {
    return `<p class="st-label">${t("Die Formkurve erscheint ab zwei Spielen.")}</p>`;
  }
  const { min, max, step, x, y } = chartScale();
  let grid = "";
  for (let v = min; v <= max; v += step) {
    grid += `<line x1="${CHART.left}" x2="${CHART.width - CHART.right}" y1="${y(v)}" y2="${y(v)}" class="st-grid"/>
      <text x="0" y="${y(v) + 4}" class="st-axis">${signed(v)}</text>`;
  }
  const line = (old) => {
    const points = curve
      .map((p, i) => (p.old === old ? `${x(i).toFixed(1)},${y(p.smooth).toFixed(1)}` : ""))
      .filter(Boolean);
    if (points.length < 2) return "";
    const base = CHART.height - CHART.bottom;
    const from = points[0].split(",")[0];
    const to = points[points.length - 1].split(",")[0];
    return `<polygon class="st-area" points="${from},${base} ${points.join(" ")} ${to},${base}"/>
      <polyline class="st-line" points="${points.join(" ")}"/>`;
  };
  const dots = curve
    .map(
      (p, i) =>
        `<circle cx="${x(i).toFixed(1)}" cy="${y(p.value).toFixed(1)}" r="3" class="st-dot ${p.old ? "old" : ""}"/>`,
    )
    .join("");
  const last = curve[curve.length - 1];
  return `
    <svg id="stats-chart" viewBox="0 0 ${CHART.width} ${CHART.height}" role="img"
      aria-label="${t("Formkurve der letzten {0} Spiele, zuletzt {1}", curve.length, curveText(last.value))}">
      <defs><linearGradient id="st-area-fill" gradientUnits="userSpaceOnUse" x1="0" x2="0"
        y1="${CHART.top}" y2="${CHART.height - CHART.bottom}"><stop offset="0"/><stop offset="1"/></linearGradient></defs>
      ${grid}${line(true)}${line(false)}${dots}
      <circle id="stats-chart-marker" r="5" class="st-marker" visibility="hidden"/>
    </svg>
    <div class="st-legend st-label">
      <span><i class="st-key-dot"></i>Match</span>
      ${curve.some((p) => p.old) ? `<span><i class="st-key-dot old"></i>${t("Alte Berechnung")}</span>` : ""}
      <span><i class="st-key-line"></i>${t("Schnitt aus 5")}</span>
    </div>
    <div id="stats-chart-info" class="st-label">${t("Tippe auf die Kurve für einzelne Spiele")}</div>`;
}

function showChartPoint(event) {
  const svg = event.target.closest("#stats-chart");
  if (!svg) return;
  const box = svg.getBoundingClientRect();
  const { x, y } = chartScale();
  const position = ((event.clientX - box.left) / box.width) * CHART.width;
  const ratio = (position - x(0)) / (x(curve.length - 1) - x(0));
  const index = Math.round(
    Math.min(1, Math.max(0, ratio)) * (curve.length - 1),
  );
  const point = curve[index];
  const marker = document.getElementById("stats-chart-marker");
  marker.setAttribute("cx", x(index));
  marker.setAttribute("cy", y(point.value));
  marker.setAttribute("visibility", "visible");
  document.getElementById("stats-chart-info").textContent =
    t("{0}: {1}, Schnitt {2}", shortDate(point.createdAt), curveText(point.value), signed(num(point.smooth)));
}

// --- BEREICHE ---
// Rekorde aus dem Profil enthalten auch abgebrochene Matches. Beim High Finish
// ist der Modus nicht gespeichert, die alten Matches waren alle 501.
function records(stats) {
  if (state.days) return stats;
  const { profile } = data;
  const legs = [stats.bestLeg, profile[`bestLeg${state.mode}`]].filter(Boolean);
  const finishes = [
    stats.highFinish,
    state.mode === "501" ? profile.highFinish : null,
  ].filter(Boolean);
  return {
    bestLeg: legs.length ? Math.min(...legs) : null,
    highFinish: finishes.length ? Math.max(...finishes) : null,
  };
}

function overview(matches, modeMatches) {
  const stats = summarize(matches);
  const trend = averageTrend(modeMatches, state.days);
  const { bestLeg, highFinish } = records(stats);
  const { hits, attempts } = stats.doubles;
  curve = formCurve(matches);
  curveText = (value) => `Average ${num(value)}`;
  curveStep = 10;
  const last = [...stats.results]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 5)
    .reverse();

  return `
    <div class="st-card">
      <div class="st-row">
        <span class="st-label">${t("3-Dart-Average")}</span>
        ${
          trend === null
            ? ""
            : `<span class="st-trend ${trend < 0 ? "down" : ""}">${t("{0}{1} zum Zeitraum davor", trend < 0 ? "▼ −" : "▲ +", num(Math.abs(trend)))}</span>`
        }
      </div>
      <div class="st-hero">${num(stats.average)}</div>
      ${formChart()}
    </div>
    ${tiles([
      [t("Siegquote"), percent(stats.wins, stats.results.length)],
      ["First 9", num(stats.first9)],
      [t("Doppel"), attempts < MIN_DOUBLE_ATTEMPTS ? "–" : percent(hits, attempts)],
      [t("Bestes Leg"), bestLeg],
      ["High Finish", highFinish],
      [t("180er"), stats.logged.length ? stats.count(180, 180) : "–"],
    ])}
    ${
      last.length
        ? `<div class="st-card st-row">
      <span class="st-label">${last.length > 1 ? t("Letzte {0}", last.length) : t("Letztes Spiel")}</span>
      <span class="st-last">${last
        .map((m) =>
          m.won
            ? `<span class="st-badge won" aria-label="${t("Sieg")}">${t("S|Sieg")}</span>`
            : `<span class="st-badge lost" aria-label="${t("Niederlage")}">${t("N|Niederlage")}</span>`,
        )
        .join("")}</span>
    </div>`
        : ""
    }`;
}

// Übersicht für Around the Clock und Doppeltraining
function trainingOverview(matches) {
  const stats = summarizeTraining(matches);
  const isClock = state.mode === "atc";
  const share = (f) => (f.darts ? f.hits / f.darts : null);
  const top = Math.max(...stats.fields.map(share));
  const label = (f) => fieldLabel(state.mode, f.field);

  curveStep = 10;
  if (isClock) {
    curve = formCurve(matches, (m) => m.darts);
    curveText = (value) => t("{0} Darts", value);
  } else {
    curve = formCurve(matches, (m) => (m.hits / m.darts) * 100);
    curveText = (value) => t("{0} %", num(value));
  }
  const best = stats.fields
    .filter((f) => f.hits && f.darts >= MIN_FIELD_DARTS)
    .sort((a, b) => share(b) - share(a))[0];

  return `
    <div class="st-card">
      <div class="st-label">${isClock ? t("Wenigste Darts") : t("Trefferquote auf Doppel")}</div>
      <div class="st-hero">${isClock ? stats.fewestDarts : percent(stats.hits, stats.darts)}</div>
      ${formChart()}
    </div>
    ${tiles([
      [t("Durchgänge"), stats.count],
      isClock
        ? [t("Ø Darts"), num(stats.darts / stats.count)]
        : [t("Bestwert"), percent(stats.bestQuote, 1)],
      isClock
        ? [t("Trefferquote"), percent(stats.hits, stats.darts)]
        : [t("Bestes Doppel"), best ? label(best) : "–"],
    ])}
    <div class="st-card">
      <div class="st-label st-heading">${isClock ? t("Trefferquote pro Zahl") : t("Trefferquote pro Doppel")}</div>
      ${fieldGrid(
        stats.fields.map((f) => ({
          label: label(f),
          value: percent(f.hits, f.darts).replace(" ", ""),
          share: f.darts && top ? share(f) / top : null,
        })),
      )}
    </div>`;
}

function overview170(matches) {
  const stats = summarize170(matches);
  const { hits, attempts } = stats.doubles;
  // NaN: ohne gewonnenes Leg erscheint das Spiel nicht in der Kurve
  curve = formCurve(matches, (m) => wonLegDarts(replayMatch(m)) ?? NaN);
  curveText = (value) => t("{0} Darts pro Leg", num(value));
  curveStep = 10;
  return `
    <div class="st-card">
      <div class="st-label">${t("Wenigste Darts für ein Leg")}</div>
      <div class="st-hero">${stats.bestLeg ?? "–"}</div>
      ${formChart()}
    </div>
    ${tiles([
      ["Legs", stats.legs.length],
      [t("Ø Darts pro Leg"), num(stats.dartsPerLeg)],
      [t("Doppelquote"), attempts < MIN_DOUBLE_ATTEMPTS ? "–" : percent(hits, attempts)],
      ["High Finish", stats.highFinish],
      ["Average", num(stats.average)],
      [t("Siege"), stats.results.length ? t("{0} von {1}", stats.wins, stats.results.length) : "–"],
    ])}`;
}

function overview121(matches) {
  const stats = summarize121(matches);
  const { hits, attempts } = stats.doubles;
  // Ohne Check gibt es kein Finish, dann erscheint das Spiel nicht in der Kurve
  curve = formCurve(matches, (m) => m.highCheck ?? NaN);
  curveText = (value) => `Finish ${value}`;
  curveStep = 10;
  return `
    <div class="st-card">
      <div class="st-label">${t("Höchstes gechecktes Finish")}</div>
      <div class="st-hero">${stats.highCheck ?? "–"}</div>
      ${formChart()}
    </div>
    ${tiles([
      [t("Spiele"), matches.length],
      [t("Checkquote"), percent(stats.checks, stats.attempts)],
      [t("Ø Darts pro Check"), num(stats.dartsPerCheck)],
      [t("Mit 3 Darts"), stats.quickChecks],
      [t("Bestes Safehouse"), stats.bestSafehouse],
      [t("Doppelquote"), attempts < MIN_DOUBLE_ATTEMPTS ? "–" : percent(hits, attempts)],
    ])}`;
}

function overview27(matches) {
  const stats = summarize27(matches);
  const results = matches.filter(hasResult);
  const share = (f) => (f.darts ? f.hits / f.darts : null);
  const top = Math.max(...stats.fields.map(share));
  const best = stats.fields
    .filter((f) => f.hits && f.darts >= MIN_FIELD_DARTS)
    .sort((a, b) => share(b) - share(a))[0];
  curve = formCurve(matches, (m) => m.points);
  curveText = (value) => t("{0} Punkte", signed(value));
  curveStep = 10;
  return `
    <div class="st-card">
      <div class="st-label">${t("Höchste Punktzahl")}</div>
      <div class="st-hero">${signed(stats.best)}</div>
      ${formChart()}
    </div>
    ${tiles([
      [t("Spiele"), stats.count],
      [t("Ø Punkte"), signed(Math.round(stats.average))],
      [t("Trefferquote"), percent(stats.hits, stats.darts)],
      state.mode === "bob27-hard"
        ? [t("Bis Bull"), t("{0} von {1}", stats.toBull, stats.count)]
        : [t("Im Plus"), t("{0} von {1}", stats.positive, stats.count)],
      [t("Bestes Doppel"), best ? doubleLabel(best.field) : "–"],
      [t("Siege"), results.length ? t("{0} von {1}", results.filter((m) => m.won).length, results.length) : "–"],
    ])}
    <div class="st-card">
      <div class="st-label st-heading">${t("Trefferquote pro Doppel")}</div>
      ${fieldGrid(
        stats.fields.map((f) => ({
          label: doubleLabel(f.field),
          value: percent(f.hits, f.darts).replace(" ", ""),
          share: f.darts && top ? share(f) / top : null,
        })),
      )}
    </div>`;
}

// Allein zählt nur, wie schnell alle Zahlen zu sind
function soloCricketOverview(matches) {
  const stats = summarizeSoloCricket(matches);
  curve = formCurve(matches, dartsPerLeg);
  curveText = (value) => t("{0} Darts pro Leg", num(value));
  curveStep = 10;
  return `
    <div class="st-card">
      <div class="st-label">${t("Wenigste Darts für ein Leg")}</div>
      <div class="st-hero">${stats.bestLeg}</div>
      ${formChart()}
    </div>
    ${tiles([
      ["Legs", stats.legs],
      [t("Ø Darts pro Leg"), num(stats.dartsPerLeg)],
      ["MPR", num(stats.mpr, 2)],
    ])}`;
}

function cricketOverview(matches) {
  const stats = summarizeCricket(matches);
  const mostHits = Math.max(...Object.values(stats.hits));
  curve = formCurve(matches, marksPerRound);
  curveText = (value) => `MPR ${num(value, 2)}`;
  curveStep = 1;

  return `
    <div class="st-card">
      <div class="st-label">${t("MPR, Treffer pro Aufnahme")}</div>
      <div class="st-hero">${num(stats.mpr, 2)}</div>
      ${formChart()}
    </div>
    ${tiles([
      [t("Siegquote"), percent(stats.wins, stats.count)],
      [t("Spiele"), stats.count],
      [t("Bester MPR"), num(stats.bestMpr, 2)],
    ])}
    <div class="st-card">
      <div class="st-label st-heading">${t("Gewertete Treffer pro Zahl")}</div>
      ${fieldGrid(
        NUMBERS.map((n) => ({
          label: n === 25 ? "Bull" : n,
          value: stats.hits[n],
          share: mostHits ? stats.hits[n] / mostHits : null,
        })),
      )}
    </div>`;
}

const basisNote = (stats, matches) =>
  stats.logged.length < matches.length
    ? `<p class="stats-note">${t("Aus {0} von {1}. Bei älteren wurden die einzelnen Würfe noch nicht gespeichert.", stats.logged.length, plural(matches.length, t("Spiel|n"), t("Spielen|n")))}</p>`
    : "";

const NO_THROWS =
  t("Noch zu wenig Spiele. Dieser Bereich füllt sich mit jedem neuen Match, weil jetzt alle Würfe gespeichert werden.");

const SCORE_RANGES = [
  ["0–59", 0, 59],
  ["60–99", 60, 99],
  ["100–139", 100, 139],
  ["140–179", 140, 179],
  ["180", 180, 180],
];

function scoringTab(matches) {
  const stats = summarize(matches);
  if (!stats.logged.length) return hint(NO_THROWS);
  const total = stats.visits.length;
  const high = stats.count(100, 180);
  const counts = SCORE_RANGES.map(([label, min, max]) => [
    label,
    stats.count(min, max),
  ]);
  const most = Math.max(...counts.map(([, n]) => n), 1);
  return `
    <div class="st-card">
      <div class="st-label">${t("Aufnahmen ab 100")}</div>
      <div class="st-row">
        <div class="st-hero">${high}</div>
        <div class="st-label st-right">${t("{0} pro Leg", num(high / stats.legs.length))}<br>${t("bei {0}", plural(stats.legs.length, t("Leg|n"), t("Legs|n")))}</div>
      </div>
    </div>
    ${tiles([
      ["100+", stats.count(100, 139)],
      ["140+", stats.count(140, 179)],
      ["180", stats.count(180, 180)],
    ])}
    <div class="st-card">
      <div class="st-label st-heading">${t("Verteilung deiner {0} Aufnahmen", total)}</div>
      ${counts.map(([label, n]) => bar(label, `${n} · ${percent(n, total)}`, n / most)).join("")}
    </div>
    ${tiles([
      [t("Darts pro Leg"), num(stats.dartsPerLeg)],
      [t("Höchste"), stats.highScore],
      [t("Überworfen"), percent(stats.busts, total)],
    ])}
    ${basisNote(stats, matches)}`;
}

function doublesTab(matches) {
  const stats = summarize(matches);
  if (!stats.logged.length) return hint(NO_THROWS);
  const { hits, attempts } = stats.doubles;
  const quote =
    attempts < MIN_DOUBLE_ATTEMPTS
      ? `<p class="st-text">${t("Noch zu wenig Würfe auf Doppel: {0} von {1}. Gezählt wird in neuen Spielen mit Double Out.", attempts, MIN_DOUBLE_ATTEMPTS)}</p>`
      : `<div class="st-row">
          <div class="st-hero">${percent(hits, attempts)}</div>
          <div class="st-label st-right">${hits} ${t("Treffer|n")}<br>${t("{0} Versuche", attempts)}</div>
        </div>
        <div class="st-bar"><i style="width:${((hits / attempts) * 100).toFixed(1)}%"></i></div>`;
  return `
    <div class="st-card">
      <div class="st-label">${t("Doppelquote")}</div>
      ${quote}
    </div>
    <div class="st-card">
      <div class="st-label st-heading">${t("Genutzte Checkout-Chancen nach Rest")}</div>
      ${stats.checkouts
        .map((c) =>
          bar(
            `${c.min}–${c.max}`,
            c.chances
              ? t("{0} von {1} · {2}", c.hits, c.chances, percent(c.hits, c.chances))
              : t("noch keine"),
            c.chances ? c.hits / c.chances : 0,
          ),
        )
        .join("")}
    </div>
    <div class="st-card">
      <div class="st-label st-heading">${t("Höchste Finishes")}</div>
      ${
        stats.finishes
          .slice(0, 3)
          .map(
            (v) =>
              `<div class="st-row"><span class="st-number">${v.s}</span><span class="st-label">${v.match.players.length > 1 ? `${t("gegen")} ` : ""}${opponentName(v.match)} · ${shortDate(v.match.createdAt)}</span></div>`,
          )
          .join("") || `<p class="st-text">${t("Noch kein Checkout.")}</p>`
      }
      ${stats.finishes.length ? `<div class="st-row st-divider st-label"><span>${t("Ø Darts beim Checkout")}</span><span>${num(stats.checkoutDarts)}</span></div>` : ""}
    </div>
    ${basisNote(stats, matches)}`;
}

// --- SPIELE ---
function gamesTab(matches) {
  const results = matches.filter(countsForBalance);
  const wins = results.filter((m) => m.won).length;
  const losses = results.length - wins;
  const sorted = [...matches].sort((a, b) => b.createdAt - a.createdAt);
  const visible = sorted.slice(0, shownGames);
  const hidden = sorted.length - visible.length;

  return `
    ${
      results.length
        ? `<div class="st-card">
      <div class="st-row">
        <span class="st-balance"><b>${wins}</b> ${t("gewonnen")} <b>${losses}</b> ${t("verloren")}</span>
        <span class="st-label">${percent(wins, results.length)}</span>
      </div>
      <div class="st-split"><i class="won" style="flex:${wins}"></i><i class="lost" style="flex:${losses}"></i></div>
    </div>`
        : ""
    }
    ${visible.map(gameItem).join("")}
    ${hidden > 0 ? `<button type="button" class="st-more" data-more>${t("Mehr anzeigen ({0})", hidden)}</button>` : ""}
    ${visible.some(isOldMatch) ? `<p class="stats-note">${t("* Alte Berechnung ohne überworfene Aufnahmen. Zählt nicht mehr zum Average, sobald neue Spiele da sind.")}</p>` : ""}`;
}

function gameItem(match) {
  const score = match.legsScore || match.name?.match(/\d+:\d+/)?.[0];
  let value; // die wichtigste Zahl des Spiels
  if (isSoloCricket(match)) value = `<b>${t("{0} Darts", match.darts)}</b>`;
  else if (isCricket(match)) value = `MPR ${num(marksPerRound(match), 2)}`;
  else if (match.mode === "atc") value = `<b>${t("{0} Darts", match.darts)}</b>`;
  else if (match.mode === "doubles")
    value = `<b>${percent(match.hits, match.darts)}</b>`;
  else if (is121(match))
    value = `<b>${match.highCheck ? `Finish ${match.highCheck}` : t("Kein Check")}</b>`;
  else if (is27(match)) {
    const { score, out, lastField } = playerStats27(replayMatch27(match).players[0]);
    value = `<b>${out ? t("Aus bei {0}", doubleLabel(lastField)) : t("{0} Punkte", signed(score))}</b>`;
  } else value = `Ø ${num(match.finalAvg)}${isOldMatch(match) ? "*" : ""}`;

  let mode = matchMode(match);
  if (isCricket(match)) mode = "Cricket";
  if (is27(match)) mode = modeName(match);
  if (isTraining(match) || isSoloCricket(match) || opponentName(match) === mode)
    mode = ""; // steht schon als Name da
  const facts = [value, shortDate(match.createdAt), mode].filter(Boolean);
  const isOpen = match.id === openGame;
  return `
    <details class="st-game" data-game="${esc(match.id)}" ${isOpen ? "open" : ""}>
      <summary>
        <div class="st-row">
          <span class="st-opponent">${opponentName(match)}</span>${resultBadge(match)}
        </div>
        <div class="st-row">
          <span class="st-label">${score?.includes(":") && opponentName(match) !== "Training" ? `<b>${esc(score.replace(/:/g, " : "))}</b> · ` : ""}${facts.join(" · ")}</span>
          <span class="st-chevron" aria-hidden="true"></span>
        </div>
        ${match.waiting ? `<div class="st-label">${t("⏳ Wird übertragen, sobald du online bist")}</div>` : ""}
      </summary>
      <div class="st-details">${isOpen ? gameDetails(match) : ""}</div>
    </details>`;
}

function gameDetails(match) {
  if (isTraining(match)) return trainingDetails(match);
  if (is121(match)) return details121(match);
  if (is27(match)) return details27(match);
  const balance = headToHead(data.matches, match);
  const balanceText = balance
    ? `<p class="st-label">${t("Gegen {0} insgesamt: {1} gewonnen, {2} verloren", opponentName(match), balance.wins, balance.losses)}</p>`
    : "";
  const eventText = match.tournament
    ? `<p class="st-label">${t("Turnier: {0}", esc(match.tournament))}</p>`
    : "";
  if (isCricket(match)) return balanceText + cricketDetails(match);

  const replay = replayMatch(match);
  if (!replay) {
    const values = [
      ["Average", num(match.finalAvg)],
      ["First 9", match.first9Avg > 0 ? num(match.first9Avg) : null],
      [t("Bestes Leg"), match.bestLeg ? t("{0} Darts", match.bestLeg) : null],
      [t("Höchste Aufnahme"), match.highScore || null],
    ].filter(([, value]) => value);
    return `${eventText}${balanceText}
      <table>${values.map(([label, value]) => `<tr><td>${label}</td><td>${value}</td></tr>`).join("")}</table>
      <p class="st-label">${t("Die einzelnen Würfe wurden bei diesem Spiel noch nicht gespeichert.")}</p>`;
  }

  const { players, legs } = replay;
  const heads =
    players.length === 2
      ? [t("Du"), t("Gegner")]
      : [t("Du"), ...match.players.slice(1).map(playerName)];
  const row = (label, value) =>
    `<tr><td>${label}</td>${players.map((p, i) => `<td>${value(p, i) ?? "–"}</td>`).join("")}</tr>`;
  const { hits, attempts } = doubles([match]);

  const legList = legs.map((leg, i) => gameLeg(match, leg, i)).join("");
  return `${eventText}${balanceText}
    <table>
      <tr><th></th>${heads.slice(0, players.length).map((h) => `<th>${h}</th>`).join("")}</tr>
      ${row("Average", (p) => num(p.average))}
      ${row("First 9", (p) => num(p.first9))}
      ${row(t("Doppelquote"), (_, i) => (i === 0 && attempts ? `${percent(hits, attempts)} (${hits}/${attempts})` : null))}
      ${row(t("Höchstes Finish"), (p) => p.highFinish)}
      ${row(t("Höchste Aufnahme"), (p) => p.highScore)}
      ${row("100+ / 140+ / 180", (p) => `${p.count(100, 139)} / ${p.count(140, 179)} / ${p.count(180, 180)}`)}
    </table>
    ${
      legs.length > MAX_OPEN_LEGS
        ? `<details class="st-legs"><summary>${t("Alle {0} Legs anzeigen", legs.length)}</summary>${legList}</details>`
        : legList
    }`;
}

function details121(match) {
  const { players } = replayMatch121(match);
  const stats = players.map((p) => attemptStats(p.attempts));
  const { hits, attempts } = hostStats121(match).doubles;
  const heads =
    players.length === 2
      ? [t("Du"), t("Gegner")]
      : [t("Du"), ...match.players.slice(1).map(playerName)];
  const row = (label, value) =>
    `<tr><td>${label}</td>${stats.map((s, i) => `<td>${value(s, i) ?? "–"}</td>`).join("")}</tr>`;
  const own = players[0].attempts;
  const list = own.map(attempt121).join("");
  const isDraw = players.length > 1 && !hasResult(match);
  return `
    <p class="st-label">${t("{0} Darts pro Check · {1} · {2}{3}", match.dartsPerCheck, safehouseLabel(match.safehouseRule), roundsLabel(match.rounds), isDraw ? ` ${t("· Unentschieden")}` : "")}</p>
    <table>
      <tr><th></th>${heads.map((h) => `<th>${h}</th>`).join("")}</tr>
      ${row(t("Höchstes Finish"), (s) => s.highCheck)}
      ${row(t("Checks"), (s) => t("{0} von {1}", s.checks, s.attempts))}
      ${row(t("Checkquote"), (s) => percent(s.checks, s.attempts))}
      ${row(t("Ø Darts pro Check"), (s) => num(s.dartsPerCheck))}
      ${row(t("Mit 3 Darts"), (s) => s.quickChecks)}
      ${row(t("Doppelquote"), (_, i) => (i === 0 && attempts ? `${percent(hits, attempts)} (${hits}/${attempts})` : null))}
    </table>
    ${
      own.length > MAX_OPEN_LEGS
        ? `<details class="st-legs"><summary>${t("Alle {0} Runden anzeigen", own.length)}</summary>${list}</details>`
        : list
    }`;
}

function attempt121({ target, checked, darts, secured, visits }, index) {
  const last = visits[visits.length - 1];
  const rest = last.from - (last.b ? 0 : last.s);
  return `
    <div class="st-leg">
      <div class="st-row">
        <span>${t("Runde {0}: {1}", index + 1, target)} <span class="${checked ? "st-won" : "st-lost"}">${checked ? t("gecheckt") : t("nicht geschafft")}</span></span>
        <span class="st-label">${checked ? t("{0} Darts{1}", darts, secured ? " · Safehouse" : "") : t("{0} Rest", rest)}</span>
      </div>
      <div class="st-throws">
        ${visits.map((v, i) => `<span class="${checked && i === visits.length - 1 ? "finish" : !v.b && v.s >= 100 ? "high" : ""}">${v.b ? "Bust" : v.s}</span>`).join("")}
      </div>
    </div>`;
}

function details27(match) {
  const { players } = replayMatch27(match);
  const stats = players.map(playerStats27);
  const heads =
    players.length === 2
      ? [t("Du"), t("Gegner")]
      : [t("Du"), ...match.players.slice(1).map(playerName)];
  const row = (label, value) =>
    `<tr><td>${label}</td>${stats.map((s) => `<td>${value(s)}</td>`).join("")}</tr>`;
  const isDraw = players.length > 1 && !hasResult(match);
  return `
    <p class="st-label">${modeName(match)}${isDraw ? ` ${t("· Unentschieden")}` : ""}</p>
    <table>
      <tr><th></th>${heads.map((h) => `<th>${h}</th>`).join("")}</tr>
      ${row(t("Punkte"), (s) => signed(s.score))}
      ${row(t("Trefferquote"), (s) => percent(s.hits, s.darts))}
      ${row(t("Treffer"), (s) => t("{0} von {1}", s.hits, s.darts))}
      ${row(t("Bestes Doppel"), (s) => (s.bestField ? doubleLabel(s.bestField) : "–"))}
      ${row(t("Gekommen bis"), (s) => doubleLabel(s.lastField))}
    </table>
    <p class="st-label">${t("Deine Treffer pro Feld")}</p>
    ${sessionGrid("doubles", players[0].rounds.map((r) => r.hits))}`;
}

function trainingDetails(match) {
  const heading = match.mode === "atc" ? t("Darts pro Zahl") : t("Treffer pro Feld");
  return `
    <p class="st-label">${t("{0} Treffer mit {1} Darts, Quote {2}", match.hits, match.darts, percent(match.hits, match.darts))}</p>
    ${match.log ? `<p class="st-label">${heading}</p>${sessionGrid(match.mode, [...match.log].map(Number))}` : ""}`;
}

function cricketDetails(match) {
  const replay = replayCricket(match);
  if (!replay) return "";
  const { players, legs } = replay;
  const heads = [
    t("Du"),
    ...(players.length === 2
      ? [t("Gegner")]
      : match.players.slice(1).map(playerName)),
  ];
  const row = (label, value) =>
    `<tr><td>${label}</td>${players.map((p) => `<td>${value(p)}</td>`).join("")}</tr>`;
  const legList = legs
    .map(({ winner, scores, darts }, i) => {
      const won = winner === 0;
      if (players.length === 1) {
        return `
    <div class="st-leg st-row">
      <span>Leg ${i + 1}</span><span class="st-label">${t("{0} Darts", darts)}</span>
    </div>`;
      }
      return `
    <div class="st-leg st-row">
      <span>Leg ${i + 1} <span class="${won ? "st-won" : "st-lost"}">${won ? t("gewonnen") : t("verloren")}</span></span>
      <span class="st-label">${t("{0} Punkte", scores.join(" : "))}</span>
    </div>`;
    })
    .join("");
  return `
    <table>
      <tr><th></th>${heads.map((h) => `<th>${h}</th>`).join("")}</tr>
      ${row("MPR", (p) => num(marksPerRound(p), 2))}
      ${row(t("Treffer|Cricket"), (p) => p.marks)}
      ${row("Darts", (p) => p.darts)}
      ${players.length > 1 ? NUMBERS.map((n) => row(n === 25 ? "Bull" : n, (p) => p.hits[n])).join("") : ""}
    </table>
    ${legList}`;
}

function gameLeg(match, leg, index) {
  const own = leg.visits.filter((v) => v.p === 0);
  const won = leg.winner === 0;
  const last = own[own.length - 1];
  const rest = last ? last.from - (last.b ? 0 : last.s) : match.startScore;
  const darts = own.reduce((sum, v) => sum + v.d, 0);
  const average = darts ? ((match.startScore - rest) / darts) * 3 : null;
  return `
    <div class="st-leg">
      <div class="st-row">
        <span>Leg ${index + 1} <span class="${won ? "st-won" : "st-lost"}">${won ? t("gewonnen") : t("verloren")}</span></span>
        <span class="st-label">${average === null ? "" : `Ø ${num(average)} · `}${won ? t("{0} Darts", leg.darts) : t("{0} Rest", rest)}</span>
      </div>
      <div class="st-throws">
        ${own.map((v) => `<span class="${v.finish ? "finish" : !v.b && v.s >= 100 ? "high" : ""}">${v.b ? "Bust" : v.s}</span>`).join("")}
      </div>
    </div>`;
}

// --- EIGENES BOARD ---
const hasBoardDarts = (match) => !!match.boardDarts;
const showsBoard = () => hasBoard() || data.matches.some(hasBoardDarts);

function recognitionCard({ total, right, wrong, missed, extra, mixups }) {
  if (!total) return "";
  // Mit einer Nachkommastelle, sonst wird aus wenigen Fehlern schnell 100 %
  const share =
    t("{0} %", right === total ? 100 : num(Math.min((right / total) * 100, 99.9)));
  const row = (label, value) =>
    `<div class="st-row st-text"><span>${label}</span><b>${value}</b></div>`;
  return `
    <div class="st-card">
      <div class="st-label">${t("Erkennung")}</div>
      <div class="st-number">${t("{0} richtig", share)}</div>
      ${row(t("Korrigiert"), t("{0} von {1}", total - right, plural(total, t("Dart|n"), t("Darts|n"))))}
      ${row(t("Falsches Feld"), wrong)}
      ${row(t("Nicht erkannt"), missed)}
      ${row(t("Zu viel erkannt"), extra)}
      ${
        mixups.length
          ? `<div class="st-label st-mixups">${t("Häufigste Verwechslungen")}</div>
      ${mixups
        .slice(0, 3)
        .map(({ seen, label, times }) => {
          const name = (field) => (field === "0" ? t("Daneben") : field);
          return row(t("{0} erkannt, war {1}", name(seen), name(label)), t("{0}-mal", times));
        })
        .join("")}`
          : ""
      }
    </div>`;
}

function boardTab(matches) {
  const stats = summarizeBoard(matches);
  heatPositions = stats.positions;
  const top = stats.fields.slice(0, 5);
  return `
    <div class="st-card">
      <div class="st-row">
        <span class="st-label">${t("Wo deine Darts stecken")}</span>
        <span class="st-label">${plural(stats.darts, t("Dart|n"), t("Darts|n"))}</span>
      </div>
      <canvas id="stats-heatmap" width="660" height="660" role="img"
        aria-label="${t("Heatmap deiner Darts auf der Dartscheibe")}"></canvas>
      <div class="st-scale st-label"><span>${t("selten")}</span><i></i><span>${t("oft")}</span></div>
    </div>
    ${tiles([
      ["Triple", percent(stats.trebles, stats.darts)],
      [t("Doppel"), percent(stats.doubles, stats.darts)],
      [t("Daneben"), percent(stats.misses, stats.darts)],
    ])}
    ${
      top.length
        ? `<div class="st-card">
      <div class="st-label st-heading">${t("Häufigste Felder")}</div>
      ${top.map(([field, times]) => bar(field, times, times / top[0][1])).join("")}
    </div>`
        : ""
    }
    ${recognitionCard(stats.recognition)}`;
}

// --- SEITE ---
// Scoring und Doppel gibt es nur für X01
const isX01Tab = () => state.tab === "scoring" || state.tab === "doubles";
const currentMode = () =>
  isX01Tab() && !isX01Mode(state.mode) ? "501" : state.mode;

function availableModes() {
  const known = new Set(MODES.map((mode) => mode.id));
  const others = [...new Set(data.matches.map(matchMode))]
    .filter((id) => id && !known.has(id))
    .map((id) => ({ id, label: id }));
  return [...MODES, ...others].filter(
    (mode) => !isX01Tab() || isX01Mode(mode.id),
  );
}

function render() {
  const modes = availableModes();
  if (!state.mode) {
    // 501, außer es gibt davon noch keine Spiele
    const newest = [...data.matches].sort((a, b) => b.createdAt - a.createdAt);
    const has501 = newest.some((m) => matchMode(m) === "501");
    state.mode = (!has501 && newest[0] && matchMode(newest[0])) || "501";
  }

  const isGames = state.tab === "games";
  const isBoardTab = state.tab === "board";
  const activeMode = currentMode();
  let modeMatches = data.matches;
  if (isBoardTab) modeMatches = data.matches.filter(hasBoardDarts);
  else if (!isGames) {
    modeMatches = data.matches.filter((m) => matchMode(m) === activeMode);
  }
  const matches = inPeriod(modeMatches, state.days);

  let content;
  if (data.matches.length === 0) {
    content = hint(
      data.loaded
        ? t("Noch keine Spiele aufgezeichnet.")
        : t("Noch keine Daten auf diesem Gerät."),
    );
  } else if (isBoardTab && modeMatches.length === 0) {
    content = hint(
      t("Spiele ein X01-Match mit der Eingabe „Board“. Danach siehst du hier, wo deine Darts stecken."),
    );
  } else if (matches.length === 0) {
    content = hint(
      t("Keine Spiele{0}{1}.", isBoardTab ? ` ${t("mit dem Board")}` : isGames ? "" : ` ${t("„{0}“", esc(modes.find((m) => m.id === activeMode).label))}`, state.days ? ` ${t("in diesem Zeitraum")}` : ""),
    );
  } else if (state.tab === "overview") {
    if (activeMode === "cricket") content = cricketOverview(matches);
    else if (activeMode === "cricket-solo")
      content = soloCricketOverview(matches);
    else if (activeMode === "170") content = overview170(matches);
    else if (activeMode === "121") content = overview121(matches);
    else if (activeMode.startsWith("bob27")) content = overview27(matches);
    else if (activeMode in TRAININGS) content = trainingOverview(matches);
    else content = overview(matches, modeMatches);
  } else if (state.tab === "scoring") {
    content = scoringTab(matches);
  } else if (state.tab === "doubles") {
    content = doublesTab(matches);
  } else if (isBoardTab) {
    content = boardTab(matches);
  } else {
    content = gamesTab(matches);
  }

  container.innerHTML = `
    ${segments("tab", showsBoard() || isBoardTab ? [...TABS, BOARD_TAB] : TABS, state.tab)}
    <div class="st-row st-filter">
      ${segments("days", PERIODS, state.days)}
      ${
        isGames || isBoardTab
          ? ""
          : `<select id="stats-mode" aria-label="${t("Spielmodus")}">
        ${modes.map(({ id, label }) => `<option value="${esc(id)}" ${id === activeMode ? "selected" : ""}>${esc(label)}</option>`).join("")}
      </select>`
      }
    </div>
    ${content}`;
  const canvas = document.getElementById("stats-heatmap");
  if (canvas) drawHeatmap(canvas, heatPositions);
}

// Neue Daten anzeigen, die Auswahl bleibt
export function updateStats(newData) {
  data = newData;
  render();
}

// Beim Öffnen der Seite: immer Übersicht und alle Spiele
export function openStats(newData) {
  state.tab = "overview";
  state.days = 0;
  shownGames = PAGE_SIZE;
  openGame = null;
  updateStats(newData);
}

container.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.dataset.tab) {
    state.tab = button.dataset.tab;
  } else if (button.dataset.days) {
    state.days = Number(button.dataset.days);
    shownGames = PAGE_SIZE;
  } else if ("more" in button.dataset) {
    shownGames += PAGE_SIZE;
  }
  render();
});

container.addEventListener("change", (event) => {
  if (event.target.id !== "stats-mode") return;
  state.mode = event.target.value;
  render();
});

container.addEventListener("pointerdown", showChartPoint);
container.addEventListener("pointermove", showChartPoint);

// Immer nur ein Spiel aufgeklappt. toggle steigt nicht auf, daher capture.
container.addEventListener(
  "toggle",
  (event) => {
    const item = event.target;
    const id = item.dataset.game;
    if (!id) return;
    if (!item.open) {
      if (openGame === id) openGame = null;
      return;
    }
    openGame = id;
    container.querySelectorAll(".st-game[open]").forEach((other) => {
      if (other !== item) other.open = false;
    });
    const details = item.querySelector(".st-details");
    if (!details.innerHTML) {
      details.innerHTML = gameDetails(data.matches.find((m) => m.id === id));
    }
  },
  true,
);
