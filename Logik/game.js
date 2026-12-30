// --- REINE SPIELLOGIK (X01) ---
// Kein Zugriff auf Oberfläche oder Datenbank. Ein Match besteht aus seinen
// Einstellungen (config) und der Liste aller Aufnahmen (log). Daraus lässt sich
// der Spielstand jederzeit neu berechnen: für Rückgängig und Fortsetzen.

export const LEGS_PER_SET = 3; // Darts-WM-Regel: 3 Legs = 1 Satz

const SINGLES = [...Array.from({ length: 20 }, (_, i) => i + 1), 25];
const DOUBLES = [...Array.from({ length: 20 }, (_, i) => (i + 1) * 2), 50];
const TREBLES = Array.from({ length: 20 }, (_, i) => (i + 1) * 3);
const ANY_DART = new Set([0, ...SINGLES, ...DOUBLES, ...TREBLES]);

const addDart = (totals) => {
  const result = new Set();
  totals.forEach((t) => ANY_DART.forEach((d) => result.add(t + d)));
  return result;
};
const VISIT_SCORES = addDart(addDart(ANY_DART));

// Kann man diese Punktzahl mit drei Darts überhaupt werfen?
export function isPossibleScore(points) {
  return VISIT_SCORES.has(points);
}

function buildFinishTable(lastDarts) {
  const table = new Map();
  let totals = new Set(lastDarts);
  for (let darts = 1; darts <= 3; darts++) {
    totals.forEach((t) => {
      if (!table.has(t)) table.set(t, darts);
    });
    totals = addDart(totals);
  }
  return table;
}
const FINISHES = {
  double: buildFinishTable(DOUBLES),
  single: buildFinishTable([...ANY_DART].filter((d) => d > 0)),
};

// Mindestzahl an Darts für ein Finish, oder null wenn nicht möglich
export function minFinishDarts(score, outMode) {
  return FINISHES[outMode === "single" ? "single" : "double"].get(score) ?? null;
}

const DOUBLE_POINTS = new Set(DOUBLES);

// Wie viele Darts einer Aufnahme können höchstens auf ein Doppel gegangen sein,
// ohne zu treffen? visit wie bei applyVisit, score ist der Rest davor.
export function maxMissedDoubles(score, visit) {
  const minDarts = FINISHES.double.get(score);
  if (!minDarts) return 0;
  // Beim Überwerfen ist nicht bekannt, was die einzelnen Darts gebracht haben
  if (visit.b) return 4 - minDarts;
  if (visit.s === score) return visit.d - minDarts;

  // Alle Wege durchgehen, mit drei Darts genau diese Punkte zu werfen
  const search = (rest, points, darts) => {
    if (darts === 0) return points === 0 ? 0 : -Infinity;
    const onDouble = DOUBLE_POINTS.has(rest) ? 1 : 0;
    let best = -Infinity;
    ANY_DART.forEach((dart) => {
      if (dart > points) return;
      best = Math.max(best, search(rest - dart, points - dart, darts - 1));
    });
    return best + onDouble;
  };
  return Math.max(0, search(score, visit.s, 3));
}

export function createGame(config) {
  const target =
    config.lengthMode === "bestof"
      ? Math.ceil(config.targetLegs / 2)
      : config.targetLegs;
  const isSetMode = config.lengthUnit === "sets";
  return {
    config,
    log: [],
    finished: false,
    startScore: config.startScore,
    outMode: config.outMode,
    lengthMode: config.lengthMode,
    lengthUnit: config.lengthUnit,
    targetLegs: config.targetLegs,
    legsToWin: isSetMode ? null : target,
    setsToWin: isSetMode ? target : null,
    // Im Turnier kann auch der zweite Spieler anwerfen
    activePlayerIndex: config.starter ?? 0,
    legStarterIndex: config.starter ?? 0,
    hostLegs: [], // gewonnene Legs des Profil-Inhabers (für Rekorde)
    players: config.players.map((p) => ({
      ...p,
      score: config.startScore,
      legs: 0,
      sets: 0,
      // aktuelles Leg
      totalPoints: 0,
      throws: 0,
      legDarts: 0,
      // ganzes Match
      matchTotalPoints: 0,
      matchDarts: 0,
      matchFirst9Total: 0,
      matchFirst9Darts: 0,
      missedDoubles: 0,
      bestLegDarts: null,
      highScore: 0,
      lastCheckoutDart: null,
    })),
  };
}

// Überworfen? (Auch "genau auf 0", wenn dafür kein gültiges Finish existiert)
export function isBust(game, points) {
  const rest = game.players[game.activePlayerIndex].score - points;
  if (rest === 0) return minFinishDarts(points, game.outMode) === null;
  return rest < (game.outMode === "single" ? 1 : 2);
}

// Verbucht eine Aufnahme des aktiven Spielers.
// visit: { s: Punkte, d: Darts, b: überworfen, m: Fehlversuche auf Doppel }
// Rückgabe: "bust" | "score" | "leg" | "set" | "match"
// Eine Aufnahme aus einzelnen Darts { points, isDouble }. player: Rest und
// outMode. state ist "open" (es fehlen Darts), "score", "bust" oder "finish".
// maxMissed: So viele Darts können am Doppel vorbeigegangen sein.
export function dartsVisit({ score, outMode }, darts) {
  const isDoubleOut = outMode !== "single";
  let rest = score;
  let points = 0;
  let maxMissed = 0;
  for (const [i, dart] of darts.entries()) {
    const wasOnDouble = DOUBLE_POINTS.has(rest);
    rest -= dart.points;
    points += dart.points;
    if (rest === 0 && (dart.isDouble || !isDoubleOut)) {
      return { state: "finish", visit: { s: points, d: i + 1 }, maxMissed };
    }
    if (wasOnDouble) maxMissed++;
    if (rest <= 0 || (rest === 1 && isDoubleOut)) {
      const visit = { s: points, d: 3, b: 1 }; // überworfen zählt als 3 Darts
      return { state: "bust", rest, visit, maxMissed };
    }
  }
  const state = darts.length < 3 ? "open" : "score";
  return { state, visit: { s: points, d: 3 }, maxMissed };
}

export function applyVisit(game, visit) {
  const index = game.activePlayerIndex;
  const player = game.players[index];
  const darts = visit.d || 3;
  const points = visit.b ? 0 : visit.s;

  game.log.push({ ...visit, p: index });

  if (player.throws < 3) {
    player.matchFirst9Total += points;
    player.matchFirst9Darts += darts;
  }
  player.throws++;
  player.legDarts += darts;
  player.totalPoints += points;
  player.matchTotalPoints += points;
  player.matchDarts += darts;
  player.missedDoubles += visit.m || 0;
  player.highScore = Math.max(player.highScore, points);
  player.score -= points;

  if (player.score > 0) {
    game.activePlayerIndex = (index + 1) % game.players.length;
    return visit.b ? "bust" : "score";
  }

  // --- LEG GEWONNEN ---
  player.lastCheckoutDart = darts;
  if (player.bestLegDarts === null || player.legDarts < player.bestLegDarts) {
    player.bestLegDarts = player.legDarts;
  }
  if (index === 0) {
    game.hostLegs.push({ finish: points, darts: player.legDarts });
  }

  player.legs++;
  let result = "leg";
  if (game.lengthUnit === "sets") {
    if (player.legs >= LEGS_PER_SET) {
      result = "set";
      player.sets++;
      game.players.forEach((p) => (p.legs = 0));
      if (player.sets >= game.setsToWin) result = "match";
    }
  } else if (player.legs >= game.legsToWin) {
    result = "match";
  }

  if (result === "match") {
    game.finished = true;
    return result;
  }

  game.players.forEach((p) => {
    p.score = game.startScore;
    p.totalPoints = 0;
    p.throws = 0;
    p.legDarts = 0;
  });
  // Anwurf wechselt immer reihum
  game.legStarterIndex = (game.legStarterIndex + 1) % game.players.length;
  game.activePlayerIndex = game.legStarterIndex;
  return result;
}

export function replayGame(config, log) {
  const game = createGame(config);
  log.forEach((visit) => applyVisit(game, visit));
  return game;
}

// Nimmt die letzte Aufnahme eines Menschen zurück (samt Bot-Würfen danach).
// Rückgabe: neuer Spielstand oder null, wenn es nichts zurückzunehmen gibt.
export function undoVisit(game, replay = replayGame) {
  const log = [...game.log];
  while (log.length > 0) {
    const last = log.pop();
    if (!game.players[last.p].isBot) return replay(game.config, log);
  }
  return null;
}

const threeDartAvg = (points, darts) => (darts > 0 ? (points / darts) * 3 : 0);

export const matchAverage = (p) =>
  threeDartAvg(p.matchTotalPoints, p.matchDarts);
export const first9Average = (p) =>
  threeDartAvg(p.matchFirst9Total, p.matchFirst9Darts);

// Kompakte Aufzeichnung aller Aufnahmen: "Spieler.Punkte.Darts" (b = überworfen)
export const encodeLog = (log) =>
  log
    .map((v) => `${v.p}.${v.b ? "b" : v.s}.${v.d || 3}${v.m ? "." + v.m : ""}`)
    .join(",");

// Gegenstück zu encodeLog
export const decodeLog = (text) =>
  text.split(",").map((entry) => {
    const [p, s, d, m] = entry.split(".");
    const visit = { p: Number(p), s: Number(s) || 0, d: Number(d) };
    if (s === "b") visit.b = 1;
    if (m) visit.m = Number(m);
    return visit;
  });
