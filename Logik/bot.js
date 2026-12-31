// --- DARTBOT: WIRFT EINZELNE DARTS AUF EINE ECHTE SCHEIBE ---
// Der Bot zielt wie ein Mensch auf ein Feld und trifft je nach Stufe mehr oder
// weniger genau. Typische Scores (26, 45, 60, 100, 180), verfehlte Doppel und
// überworfene Aufnahmen entstehen dadurch von selbst.
import { minFinishDarts } from "./game.js";
import { NUMBERS as CRICKET_NUMBERS, dartCode } from "./cricket.js";
import { t } from "./i18n.js";

// avg: Match-Average gegen einen gleich starken Gegner, in jedem Modus (wird angezeigt)
export const DARTBOT_LEVELS = {
  1: { avg: 25, label: t("Einsteiger") },
  2: { avg: 32, label: t("Anfänger") },
  3: { avg: 40, label: t("Freizeitspieler") },
  4: { avg: 48, label: t("Hobbyspieler") },
  5: { avg: 55, label: t("Fortgeschritten") },
  6: { avg: 63, label: t("Liga-Spieler") },
  7: { avg: 72, label: t("Starker Spieler") },
  8: { avg: 82, label: t("Halb-Profi") },
  9: { avg: 93, label: t("Profi") },
  10: { avg: 105, label: t("Weltklasse") },
};

// Streuung in Millimetern für Stufe 1 bis 10. Jeder Modus braucht eigene Werte,
// weil Doppel und kurze Legs den Average unterschiedlich stark drücken.
// Per Simulation im Match bestimmt (gleich starker Gegner, zuerst 3 Legs): Legs,
// die der Gegner beendet, zählen mit. Nur mit zu Ende gespielten Legs gerechnet,
// wäre der Bot im Match bis zu 9 Punkte zu stark.
// Nach Änderungen an der Zielwahl neu berechnen.
const SPREADS = {
  "501-double": [40.37, 30.85, 23.83, 19.34, 16.58, 14.14, 11.91, 9.9, 8.04, 6.4],
  "501-single": [70.6, 45.23, 28.85, 21.7, 18.12, 15.26, 12.82, 10.67, 8.63, 6.77],
  "701-double": [44.61, 33.29, 25.11, 20.11, 17.14, 14.58, 12.31, 10.26, 8.38, 6.67],
  "701-single": [74.34, 47.45, 29.72, 22.07, 18.4, 15.45, 13.02, 10.82, 8.83, 6.98],
  "301-double": [34.56, 27.16, 21.67, 17.94, 15.43, 13.14, 11.05, 9.08, 7.29, 5.8],
  "301-single": [63.29, 40.66, 27.21, 20.85, 17.56, 14.82, 12.41, 10.18, 8.09, 6.23],
};

// Cricket und 170 haben eine eigene Streuung, dort wird kein Average angezeigt
const OTHER_SPREADS = [31.17, 24.95, 20.17, 16.88, 14.68, 12.64, 10.72, 8.88, 7.21, 5.74];

// 170: Fast jede Aufnahme geht aufs Finish, der Average liegt deshalb bei jedem
// Spieler viel tiefer als über 501. Angezeigt werden statt des Averages die
// Darts pro Leg.
// Per Simulation bestimmt: nach Änderungen an der Zielwahl neu berechnen.
SPREADS["170-double"] = SPREADS["170-single"] = OTHER_SPREADS;
export const DARTS_PER_LEG_170 = {
  double: [36.4, 25.5, 19, 14.9, 12.5, 10.7, 9.2, 7.9, 6.8, 5.9],
  single: [16.9, 14.3, 12, 10.3, 9.1, 8.1, 7.2, 6.4, 5.8, 5.3],
};

// --- SCHEIBE (Maße in Millimetern ab Mitte) ---
const BOARD = [
  20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5,
];
const RADIUS = {
  bull: 6.35,
  outerBull: 15.9,
  trebleInner: 99,
  trebleOuter: 107,
  doubleInner: 162,
  doubleOuter: 170,
};
const AIM_RADIUS = { S: 134, D: 166, T: 103 };

const field = (ring, number) => {
  const factor = { S: 1, D: 2, T: 3 }[ring];
  let label = ring === "S" ? String(number) : ring + number;
  if (number === 25) label = ring === "D" ? "Bull" : "25";
  return { ring, number, points: number * factor, label };
};
const MISS = { ring: "M", number: 0, points: 0, label: "0" };

function fieldAt(x, y) {
  const r = Math.hypot(x, y);
  if (r <= RADIUS.bull) return field("D", 25);
  if (r <= RADIUS.outerBull) return field("S", 25);
  if (r > RADIUS.doubleOuter) return MISS;
  const angle = (Math.atan2(x, y) * 180) / Math.PI + 360 + 9;
  const number = BOARD[Math.floor((angle % 360) / 18)];
  if (r >= RADIUS.doubleInner) return field("D", number);
  if (r >= RADIUS.trebleInner && r <= RADIUS.trebleOuter) {
    return field("T", number);
  }
  return field("S", number);
}

function gaussian() {
  const u = 1 - Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
}

function throwDart(target, spread) {
  const radius = target.number === 25 ? 0 : AIM_RADIUS[target.ring];
  const angle = (BOARD.indexOf(target.number) * 18 * Math.PI) / 180;
  // Darts streuen in der Höhe etwas mehr als zur Seite
  const x = radius * Math.sin(angle) + gaussian() * spread * 0.95;
  const y = radius * Math.cos(angle) + gaussian() * spread * 1.05;
  return fieldAt(x, y);
}

// --- ZIELWAHL ---
const NUMBERS = Array.from({ length: 20 }, (_, i) => 20 - i);
const TARGETS = [
  ...NUMBERS.map((n) => field("T", n)),
  ...NUMBERS.map((n) => field("S", n)),
  ...NUMBERS.map((n) => field("D", n)),
  field("S", 25),
  field("D", 25),
];

// Wie unbeliebt ist ein Doppel zum Beenden? (D20 und D16 sind am beliebtesten)
const DOUBLE_COST = { 20: 4, 16: 4, 8: 4.4, 18: 4.8, 12: 4.8, 10: 4.8, 4: 5 };
const doubleCost = (n) => (n === 25 ? 9 : (DOUBLE_COST[n] ?? (n % 2 ? 7 : 5.5)));

function stepCost(target) {
  if (target.number === 25) return target.ring === "D" ? 7 : 3;
  if (target.ring === "S") return 1;
  if (target.ring === "D") return 5;
  return 1.5 + (20 - target.number) * 0.1;
}

function lastDartCost(target, outMode) {
  if (target.ring === "D") return doubleCost(target.number);
  if (outMode !== "single") return Infinity;
  return target.ring === "S" ? 1 + (target.number === 25 ? 2 : 0) : 4;
}

// Bester Weg, um "rest" mit höchstens "darts" Darts zu beenden
const routeCache = new Map();
function findRoute(rest, darts, outMode) {
  const key = `${outMode}.${rest}.${darts}`;
  if (routeCache.has(key)) return routeCache.get(key);
  let best = { cost: Infinity, target: null };
  for (const target of TARGETS) {
    const left = rest - target.points;
    let cost = Infinity;
    if (left === 0) cost = lastDartCost(target, outMode);
    else if (left > 0 && darts > 1) {
      cost = stepCost(target) + 0.5 + findRoute(left, darts - 1, outMode).cost;
    }
    if (cost < best.cost) best = { cost, target };
  }
  routeCache.set(key, best);
  return best;
}

// Wie ungünstig ist dieser Rest für die nächste Aufnahme?
function leaveCost(rest, outMode) {
  if (rest < (outMode === "single" ? 1 : 2)) return 60;
  if (rest > 170) return 15 + (rest - 170) / 10;
  if (minFinishDarts(rest, outMode) === null) return 24;
  return findRoute(rest, 3, outMode).cost + rest / 40;
}

// Kein Finish mehr möglich: punkten und dabei einen guten Rest stellen
function findSetup(rest, outMode) {
  let best = { cost: Infinity, target: TARGETS[0] };
  for (const target of TARGETS) {
    if (target.ring === "D" || target.number === 25) continue;
    // Bei hohem Rest zielt man auf die Triples 20, 19 und 18
    if (rest > 100 && (target.ring !== "T" || target.number < 18)) continue;
    let cost = leaveCost(rest - target.points, outMode);
    if (target.ring === "T") {
      // Meist landet der Dart nur im einfachen Feld
      cost = cost * 0.5 + leaveCost(rest - target.number, outMode) * 0.5;
    }
    if (cost < best.cost) best = { cost, target };
  }
  return best.target;
}

const isBogey = (rest, outMode) =>
  rest <= 170 && minFinishDarts(rest, outMode) === null;

// Rest über 170: einfach auf die 20. Nur der letzte Dart weicht auf die 19 oder
// 18 aus, wenn sonst ein Rest ohne Finish stehen bliebe.
function findScoringTarget(rest, dartsLeft, outMode) {
  if (dartsLeft > 1) return field("T", 20);
  const number =
    [20, 19, 18].find(
      (n) => !isBogey(rest - n * 3, outMode) && !isBogey(rest - n, outMode),
    ) ?? 20;
  return field("T", number);
}

function chooseTarget(rest, dartsLeft, outMode, level) {
  if (rest > 230) {
    // Gute Spieler wechseln ab und zu auf die 19
    const switchTo19 = level >= 5 && dartsLeft < 3 && Math.random() < 0.12;
    return field("T", switchTo19 ? 19 : 20);
  }
  if (rest > 170) return findScoringTarget(rest, dartsLeft, outMode);
  // Einsteiger kennen die Wege nicht und werfen oft einfach weiter auf die 20
  if (rest > 62 && Math.random() < 0.55 - level * 0.1) return field("T", 20);

  const minDarts = minFinishDarts(rest, outMode);
  return minDarts !== null && minDarts <= dartsLeft
    ? findRoute(rest, dartsLeft, outMode).target
    : findSetup(rest, outMode);
}

// Nicht jede Aufnahme ist gleich konzentriert: Faktor für die Streuung
export const visitForm = () => Math.max(0.7, 1 + gaussian() * 0.1);

// Eine komplette Aufnahme.
// Rückgabe: Punkte, geworfene Darts, überworfen ja/nein und die Felder
export function throwBotVisit(score, level, startScore, outMode, spread) {
  const visitSpread =
    (spread ?? SPREADS[`${startScore}-${outMode}`][level - 1]) * visitForm();
  const fields = [];
  let rest = score;

  for (let dart = 1; dart <= 3; dart++) {
    const target = chooseTarget(rest, 4 - dart, outMode, level);
    const hit = throwDart(target, visitSpread);
    fields.push(hit.label);
    rest -= hit.points;

    if (rest === 0 && (outMode === "single" || hit.ring === "D")) {
      return { points: score, darts: dart, bust: false, fields };
    }
    if (rest < (outMode === "single" ? 1 : 2)) {
      return { points: score - rest, darts: 3, bust: true, fields };
    }
  }
  return { points: score - rest, darts: 3, bust: false, fields };
}

// --- CRICKET ---
// Der Bot wirft so genau wie bei 170. Angezeigt wird sein MPR (Treffer pro
// Aufnahme) gegen einen gleich starken Gegner.
// Per Simulation bestimmt: nach Änderungen an Zielwahl oder Wurf neu berechnen.
export const CRICKET_MPR = [1.2, 1.6, 2, 2.4, 2.8, 3.2, 3.7, 4.2, 4.8, 5.4];

// Schließen von der 20 abwärts, Bull zuletzt. Bei Rückstand auf einer eigenen
// Zahl punkten, die ein Gegner noch offen hat. Ab Stufe 5 auch, um einen
// kleinen Vorsprung auszubauen. Schwache Stufen vergessen das öfter.
function chooseCricketTarget(players, index, level) {
  const me = players[index];
  const others = players.filter((_, i) => i !== index);
  const isOpen = (n) => others.some((p) => p.board[n] < 3);
  const toClose = CRICKET_NUMBERS.filter((n) => me.board[n] < 3);
  const toScore = CRICKET_NUMBERS.filter((n) => me.board[n] === 3 && isOpen(n));
  const lead = me.score - Math.max(...others.map((p) => p.score));

  const best = toScore[0];
  const wantsPoints = lead < 0 || (level >= 5 && lead < best);
  const thinksAhead = Math.random() < 0.35 + level * 0.065;
  let number = toClose[0] ?? best;
  if (best && best !== 25 && wantsPoints && thinksAhead) number = best;

  if (number === 25) return field("D", 25);
  // Fehlt nur noch ein Treffer und gibt es keine Punkte, reicht das große Feld
  const needsSingle = me.board[number] === 2 && !isOpen(number);
  return field(needsSingle ? "S" : "T", number);
}

// Ein Dart als Zahl wie in cricket.js. players: Spieler aus cricketState,
// form: visitForm(), gilt für die ganze Aufnahme
export function throwBotCricketDart(players, index, level, form) {
  const target = chooseCricketTarget(players, index, level);
  const hit = throwDart(target, OTHER_SPREADS[level - 1] * form);
  if (!CRICKET_NUMBERS.includes(hit.number)) return 0;
  return dartCode(hit.number, { S: 1, D: 2, T: 3 }[hit.ring]);
}
