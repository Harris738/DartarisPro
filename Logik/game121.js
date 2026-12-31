// --- TRAININGSSPIEL 121 ---
// Reine Regeln und Auswertung, ohne Oberfläche und Datenbank. Wie bei X01
// besteht ein Spiel aus Einstellungen (config) und allen Aufnahmen (log).
// config: { players, dartsPerCheck, safehouseRule, rounds } (rounds 0 = unendlich)
import { minFinishDarts, decodeLog } from "./game.js";
import { t } from "./i18n.js";

const START = 121;
const END = 170;

export const DARTS_PER_CHECK = [3, 6, 9, 12, 15];
export const ROUNDS = [10, 25, 0];
export const SAFEHOUSE_RULES = [
  {
    id: "three",
    label: "After Check with 3 Darts",
    text: t("Nur ein Finish mit höchstens 3 Darts wird gesichert"),
  },
  {
    id: "each",
    label: "After each Check",
    text: t("Jedes gecheckte Finish wird gesichert"),
  },
  {
    id: "start",
    label: "Back to the Start",
    text: t("Nicht geschafft: zurück auf 121"),
  },
];

// Bei 3 Darts pro Check fallen Zahlen weg, die so nicht zu checken sind (z. B. 159)
function nextTarget(target, dartsPerCheck) {
  let next = target + 1;
  while (dartsPerCheck === 3 && minFinishDarts(next, "double") === null) next++;
  return next;
}

export function createGame121(config) {
  return {
    config,
    log: [],
    finished: false,
    startScore: START,
    outMode: "double",
    activePlayerIndex: 0,
    attemptStart: 0, // so viele Aufnahmen gehören zu fertigen Versuchen
    players: config.players.map((p) => ({
      ...p,
      score: START,
      target: START,
      safehouse: START,
      dartsLeft: config.dartsPerCheck,
      visits: [], // Aufnahmen des laufenden Versuchs
      attempts: [], // { target, checked, darts, secured, visits }
    })),
  };
}

// Verbucht eine Aufnahme des aktiven Spielers (visit wie bei applyVisit).
// Rückgabe: "bust" | "score" | "check" | "fail", danach game.finished prüfen
export function applyVisit121(game, visit) {
  const { dartsPerCheck, safehouseRule, rounds } = game.config;
  const index = game.activePlayerIndex;
  const player = game.players[index];

  game.log.push({ ...visit, p: index });
  player.visits.push({ ...visit, from: player.score });
  player.dartsLeft -= visit.d || 3;
  if (!visit.b) player.score -= visit.s;

  const checked = player.score === 0;
  if (!checked && player.dartsLeft > 0) return visit.b ? "bust" : "score";

  // --- VERSUCH ZU ENDE ---
  const { target } = player;
  const darts = dartsPerCheck - player.dartsLeft;
  const secured =
    checked &&
    (safehouseRule === "each" || (safehouseRule === "three" && darts <= 3));
  player.attempts.push({
    target,
    checked,
    darts,
    secured,
    visits: player.visits,
  });
  if (secured) player.safehouse = target;
  player.done = checked && target === END;
  if (!player.done) {
    player.target = checked
      ? nextTarget(target, dartsPerCheck)
      : player.safehouse;
    player.score = player.target;
  }
  player.visits = [];
  player.dartsLeft = dartsPerCheck;

  game.attemptStart = game.log.length;
  game.activePlayerIndex = (index + 1) % game.players.length;
  // Schluss ist immer erst, wenn alle gleich viele Versuche hatten
  if (game.activePlayerIndex === 0) {
    game.finished =
      game.players.some((p) => p.done) ||
      (rounds > 0 && player.attempts.length >= rounds);
  }
  return checked ? "check" : "fail";
}

export function replayGame121(config, log) {
  const game = createGame121(config);
  log.forEach((visit) => applyVisit121(game, visit));
  return game;
}

// Beim Beenden von Hand zählt ein angefangener Versuch nicht mit
export const withoutOpenAttempt = (game) =>
  replayGame121(game.config, game.log.slice(0, game.attemptStart));

const best = (values) => (values.length ? Math.max(...values) : null);

// Werte aus einer Liste von Versuchen
export function attemptStats(attempts) {
  const checks = attempts.filter((a) => a.checked);
  const visits = attempts.flatMap((a) => a.visits);
  const missed = visits.reduce((sum, v) => sum + (v.m || 0), 0);
  return {
    attempts: attempts.length,
    checks: checks.length,
    highCheck: best(checks.map((a) => a.target)),
    quickChecks: checks.filter((a) => a.darts <= 3).length,
    bestSafehouse: best(checks.filter((a) => a.secured).map((a) => a.target)),
    dartsPerCheck: checks.length
      ? checks.reduce((sum, a) => sum + a.darts, 0) / checks.length
      : null,
    doubles: { hits: checks.length, attempts: checks.length + missed },
  };
}

// Es gewinnt das höchste gecheckte Finish, null bei Gleichstand
export function winner121(game) {
  const highs = game.players.map((p) => attemptStats(p.attempts).highCheck ?? 0);
  const top = Math.max(...highs);
  const leaders = game.players.filter((_, i) => highs[i] === top);
  return leaders.length === 1 ? leaders[0] : null;
}

// Gespeichertes Spiel aus user_stats nachspielen
const replays = new WeakMap();
export function replayMatch121(match) {
  if (!replays.has(match)) {
    const players = match.players.map((name) => ({ name }));
    replays.set(
      match,
      replayGame121({ ...match, players }, decodeLog(match.log)),
    );
  }
  return replays.get(match);
}

export const hostStats121 = (match) =>
  attemptStats(replayMatch121(match).players[0].attempts);

export const summarize121 = (matches) =>
  attemptStats(matches.flatMap((m) => replayMatch121(m).players[0].attempts));
