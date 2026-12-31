// --- AUSWERTUNG DER MATCHES ---
// Reine Berechnung ohne Oberfläche und Datenbank. Grundlage sind die Einträge
// aus user_stats. Spieler 0 ist immer der Profil-Inhaber.
import {
  createGame,
  applyVisit,
  decodeLog,
  minFinishDarts,
  matchAverage,
  first9Average,
} from "./game.js";
import { TRAININGS, isTraining } from "./training.js";
import { isCricket, isSoloCricket } from "./cricket.js";
import { t } from "./i18n.js";

const DAY = 24 * 60 * 60 * 1000;

// Einträge im Modus-Menü. Neue Spielarten hier ergänzen und in matchMode zuordnen.
export const MODES = [
  { id: "501", label: "501" },
  { id: "301", label: "301" },
  { id: "701", label: "701" },
  { id: "cricket", label: "Cricket" },
  { id: "cricket-solo", label: t("Cricket solo") },
  { id: "170", label: "170" },
  { id: "121", label: "121" },
  ...Object.entries(TRAININGS).map(([id, { label }]) => ({ id, label })),
  { id: "bob27-easy", label: t("Bob's 27 einfach") },
  { id: "bob27-hard", label: t("Bob's 27 schwierig") },
];

// Nur X01 zählt zum Average und hat die Bereiche Scoring und Doppel.
// 170, 121 und Bob's 27 laufen über den X01-Counter, sind aber Training.
export const isX01Mode = (id) =>
  id !== "170" &&
  id !== "121" &&
  !id.startsWith("cricket") &&
  !id.startsWith("bob27") &&
  !(id in TRAININGS);

export const is27 = (match) => match.mode === "bob27";

export function matchMode(match) {
  if (isSoloCricket(match)) return "cricket-solo";
  if (isTraining(match) || isCricket(match)) return match.mode;
  // Die Punkte der beiden Modi lassen sich nicht vergleichen
  if (is27(match)) return match.hard ? "bob27-hard" : "bob27-easy";
  return String(
    match.startScore || match.name?.match(/\b(501|301)\b/)?.[1] || "",
  );
}

// Matches vor Version 2 haben überworfene Aufnahmen nicht mitgezählt. Sobald es
// neue Matches gibt, zählen für die Gesamtwerte deshalb nur noch diese.
// Training und Cricket haben keinen Average und zählen nie mit.
export const isOldMatch = (match) => !(match.v >= 2);
export function matchesForTotals(matches) {
  const x01 = matches.filter((m) => isX01Mode(matchMode(m)));
  const current = x01.filter((m) => !isOldMatch(m));
  return current.length > 0 ? current : x01;
}

// days = 0: alle. skipDays überspringt die letzten Tage (für den Vergleich davor)
export function inPeriod(matches, days, skipDays = 0) {
  if (!days) return matches;
  const end = Date.now() - skipDays * DAY;
  return matches.filter(
    (m) =>
      m.createdAt > end - days * DAY && (!skipDays || m.createdAt <= end),
  );
}

export const hasResult = (match) =>
  match.players?.length > 1 && typeof match.won === "boolean";

export const is170 = (match) => matchMode(match) === "170";
export const is121 = (match) => matchMode(match) === "121";

// Zählt zur Bilanz unter "Spiele" und gegen Gegner? Training nicht.
export const countsForBalance = (match) =>
  hasResult(match) && !is170(match) && !is121(match) && !is27(match);

const sum = (list, value) => list.reduce((total, x) => total + value(x), 0);
const mean = (list) => (list.length ? sum(list, (x) => x) / list.length : null);
const best = (list, pick) => (list.length ? pick(...list) : null);

// Spielt den Wurfverlauf nach: Legs mit allen Aufnahmen und Werte je Spieler.
// null bei Matches ohne gespeicherten Wurfverlauf.
const replays = new WeakMap();
export function replayMatch(match) {
  if (!match.log) return null;
  if (replays.has(match)) return replays.get(match);

  // Ohne Ziel gespielt, damit nur der Verlauf zählt und nicht das Matchende
  const game = createGame({
    players: match.players.map((name) => ({ name })),
    startScore: match.startScore,
    outMode: match.outMode,
    lengthMode: "firstto",
    lengthUnit: "legs",
    targetLegs: Infinity,
  });
  const legs = [];
  let visits = [];
  decodeLog(match.log).forEach((visit) => {
    game.activePlayerIndex = visit.p;
    const from = game.players[visit.p].score;
    const result = applyVisit(game, visit);
    const finish = result === "leg";
    visits.push({ ...visit, from, finish });
    if (finish) {
      legs.push({
        visits,
        winner: visit.p,
        darts: sum(
          visits.filter((v) => v.p === visit.p),
          (v) => v.d,
        ),
      });
      visits = [];
    }
  });

  const all = legs.flatMap((leg) => leg.visits);
  const replay = {
    legs,
    players: game.players.map((player, index) => {
      const own = all.filter((v) => v.p === index);
      return {
        average: matchAverage(player),
        first9: first9Average(player),
        ...scoring(own),
      };
    }),
  };
  replays.set(match, replay);
  return replay;
}

// Ø Darts der gewonnenen Legs eines Spielers, null ohne gewonnenes Leg
export const wonLegDarts = (replay, index = 0) =>
  mean(replay.legs.filter((l) => l.winner === index).map((l) => l.darts));

function scoring(visits) {
  const count = (min, max) =>
    visits.filter((v) => !v.b && v.s >= min && v.s <= max).length;
  return {
    visits,
    busts: visits.filter((v) => v.b).length,
    count,
    highScore: best(
      visits.filter((v) => !v.b).map((v) => v.s),
      Math.max,
    ),
    highFinish: best(
      visits.filter((v) => v.finish).map((v) => v.s),
      Math.max,
    ),
  };
}

// Treffer und Versuche auf Doppel. Erst ab Version 3 sind alle Fehlversuche
// erfasst, ältere Matches würden die Quote zu gut aussehen lassen.
export function doubles(matches) {
  const visits = matches
    .filter((m) => m.v >= 3 && m.outMode === "double" && m.log)
    .flatMap((m) => replayMatch(m).players[0].visits);
  const hits = visits.filter((v) => v.finish).length;
  return { hits, attempts: hits + sum(visits, (v) => v.m || 0) };
}

const CHECKOUT_RANGES = [
  [2, 40],
  [41, 80],
  [81, 120],
  [121, 170],
];

// Geworfene Darts des Profil-Inhabers, 0 bei Matches ohne gespeicherte Würfe.
// Cricket, Training und Bob's 27 speichern die Anzahl, sonst zählt der Verlauf.
const thrownDarts = (match) =>
  match.darts ??
  (match.log
    ? sum(
        decodeLog(match.log).filter((visit) => visit.p === 0),
        (visit) => visit.d,
      )
    : 0);

// Alle Werte für „Mein Profil“. profile enthält die gespeicherten Rekorde.
export function profileStats(matches, profile) {
  const x01 = matches.filter((match) => isX01Mode(matchMode(match)));
  const stats = summarize(x01);
  const games = matches.filter(countsForBalance);
  const pickBest = (values, pick) => best(values.filter(Boolean), pick);
  return {
    average: stats.average,
    darts: sum(matches, thrownDarts),
    matches: games.length,
    wins: games.filter((match) => match.won).length,
    high: [
      { label: "180", count: stats.count(180, 180) },
      { label: "140+", count: stats.count(140, 179) },
      { label: "100+", count: stats.count(100, 139) },
    ],
    highFinish: pickBest([stats.highFinish, profile.highFinish], Math.max),
    // 701 spielen nur wenige, deshalb erst mit einem Ergebnis
    bestLegs: ["501", "301", "701"]
      .map((start) => ({
        start,
        darts: pickBest(
          [
            summarize(x01.filter((match) => matchMode(match) === start)).bestLeg,
            profile[`bestLeg${start}`],
          ],
          Math.min,
        ),
      }))
      .filter(({ start, darts }) => start !== "701" || darts),
  };
}

// Alle Werte für die Bereiche Übersicht, Scoring und Doppel
export function summarize(matches) {
  const totals = matchesForTotals(matches);
  const results = matches.filter(hasResult);
  const logged = matches.filter((m) => m.log);
  const legs = logged.flatMap((m) => replayMatch(m).legs);
  const wonLegs = legs.filter((leg) => leg.winner === 0);
  const own = logged.flatMap((match) =>
    replayMatch(match).players[0].visits.map((v) => ({ ...v, match })),
  );
  const chances = own.filter(
    (v) => minFinishDarts(v.from, v.match.outMode) !== null,
  );
  const finishes = own.filter((v) => v.finish).sort((a, b) => b.s - a.s);

  return {
    average: mean(totals.map((m) => m.finalAvg).filter(Boolean)),
    first9: mean(totals.map((m) => m.first9Avg).filter(Boolean)),
    wins: results.filter((m) => m.won).length,
    results,
    logged,
    legs,
    ...scoring(own),
    dartsPerLeg: mean(wonLegs.map((leg) => leg.darts)),
    bestLeg: best(
      wonLegs.map((leg) => leg.darts),
      Math.min,
    ),
    doubles: doubles(matches),
    checkouts: CHECKOUT_RANGES.map(([min, max]) => {
      const inRange = chances.filter((v) => v.from >= min && v.from <= max);
      return {
        min,
        max,
        chances: inRange.length,
        hits: inRange.filter((v) => v.finish).length,
      };
    }),
    finishes,
    checkoutDarts: mean(finishes.map((v) => v.d)),
  };
}

// 170 zählt nicht zum Gesamt-Average, hat hier aber einen eigenen
export const summarize170 = (matches) => ({
  ...summarize(matches),
  average: mean(matches.map((m) => m.finalAvg).filter(Boolean)),
});

// Unterschied zum gleich langen Zeitraum davor, null ohne fairen Vergleich
export function averageTrend(matches, days) {
  if (!days) return null;
  const average = (list) =>
    mean(
      list
        .filter((m) => !isOldMatch(m))
        .map((m) => m.finalAvg)
        .filter(Boolean),
    );
  const now = average(inPeriod(matches, days));
  const before = average(inPeriod(matches, days, days));
  return now === null || before === null ? null : now - before;
}

// Wert je Match (älteste zuerst), sonst der Average, mit gleitendem Schnitt
// aus 5. Alte und neue Matches werden getrennt gemittelt, weil sie
// verschieden berechnet sind.
export function formCurve(matches, value = (m) => m.finalAvg, limit = 30) {
  const sorted = matches
    .filter((m) => !isNaN(value(m))) // Punkte können auch negativ sein
    .sort((a, b) => a.createdAt - b.createdAt);
  return sorted
    .map((match, i) => {
      const old = isOldMatch(match);
      const group = sorted
        .slice(0, i + 1)
        .filter((m) => isOldMatch(m) === old)
        .slice(-5);
      return {
        value: value(match),
        smooth: mean(group.map(value)),
        createdAt: match.createdAt,
        old,
      };
    })
    .slice(-limit);
}

// Bilanz gegen den Gegner dieses Matches, nur bei zwei Spielern
export function headToHead(matches, match) {
  if (!countsForBalance(match) || match.players.length !== 2) return null;
  const key = (m) => m.players[1].trim().toLowerCase();
  const games = matches.filter(
    (m) =>
      countsForBalance(m) && m.players.length === 2 && key(m) === key(match),
  );
  const wins = games.filter((m) => m.won).length;
  return { wins, losses: games.length - wins };
}
