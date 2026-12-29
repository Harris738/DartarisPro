// --- CRICKET ---
// Reine Regeln ohne Oberfläche und Datenbank. Ein Match ist die Liste aller
// Darts (log), der Stand wird daraus jedes Mal neu berechnet.

// 25 = Bull
export const NUMBERS = [20, 19, 18, 17, 16, 15, 25];

export const isCricket = (match) => match.mode === "cricket";

// Allein gibt es keine Punkte, es zählt nur, wie viele Darts man bis zum
// Schließen aller Zahlen braucht. Die Regeln unten ergeben das von selbst.
export const isSoloCricket = (match) =>
  isCricket(match) && match.players.length === 1;

// Ein Dart als Zahl: Treffer * 100 + Feld, 0 = daneben.
// 320 = Triple 20, 125 = Single Bull, 225 = Bull
export const dartCode = (field, marks) => marks * 100 + field;

export function dartLabel(code) {
  if (!code) return "–";
  const field = code % 100;
  const marks = Math.floor(code / 100);
  if (field === 25) return marks === 2 ? "Bull" : "SB";
  return ["", "D", "T"][marks - 1] + field;
}

const emptyBoard = () => Object.fromEntries(NUMBERS.map((n) => [n, 0]));

// Spielstand aus Einstellungen { players: Namen, targetLegs } und Darts
export function cricketState({ players: names, targetLegs }, log) {
  const players = names.map((name) => ({
    name,
    legs: 0,
    score: 0, // Punkte im laufenden Leg
    board: emptyBoard(), // Treffer je Zahl im laufenden Leg, 3 = zu
    darts: 0,
    legDarts: 0, // Darts im laufenden Leg
    marks: 0, // gewertete Treffer im ganzen Match
    hits: emptyBoard(), // dieselben, aufgeteilt nach Zahl
  }));
  const state = {
    players,
    active: 0,
    visit: null, // letzte Aufnahme: { player, darts, done }
    legs: [], // beendete Legs: { winner, scores, darts }, Darts des Gewinners
    winner: null,
  };

  for (const code of log) {
    if (!state.visit || state.visit.done) {
      state.visit = { player: state.active, darts: [], done: false };
    }
    const player = players[state.active];
    const { visit } = state;
    visit.darts.push(code);
    player.darts++;
    player.legDarts++;
    if (code) scoreDart(players, player, code % 100, Math.floor(code / 100));

    const wonLeg =
      NUMBERS.every((n) => player.board[n] === 3) &&
      players.every((p) => player.score >= p.score);
    if (wonLeg) {
      visit.done = true;
      player.legs++;
      state.legs.push({
        winner: state.active,
        scores: players.map((p) => p.score),
        darts: player.legDarts,
      });
      if (player.legs === targetLegs) {
        state.winner = state.active;
        break;
      }
      players.forEach((p) => {
        p.score = 0;
        p.legDarts = 0;
        p.board = emptyBoard();
      });
      // Der Anwurf wechselt mit jedem Leg
      state.active = state.legs.length % players.length;
    } else if (visit.darts.length === 3) {
      visit.done = true;
      state.active = (state.active + 1) % players.length;
    }
  }
  return state;
}

// Erst schließen, dann punkten. Punkte gibt es nur, solange die Zahl bei
// mindestens einem Gegner noch offen ist.
function scoreDart(players, player, field, marks) {
  const closing = Math.min(marks, 3 - player.board[field]);
  const isOpen = players.some((p) => p !== player && p.board[field] < 3);
  const scoring = isOpen ? marks - closing : 0;
  player.board[field] += closing;
  player.score += scoring * field;
  player.marks += closing + scoring;
  player.hits[field] += closing + scoring;
}

// MPR (Marks per Round): gewertete Treffer pro drei Darts
export const marksPerRound = ({ marks, darts }) =>
  darts ? (marks / darts) * 3 : 0;

// Eintrag für user_stats. Spieler 0 ist immer der Profil-Inhaber.
export function cricketEntry(uid, config, log) {
  const { players, legs, winner } = cricketState(config, log);
  const ownLegs = legs.filter((leg) => leg.winner === 0);
  const legsScore = players.map((p) => p.legs).join(":");
  return {
    v: 3,
    uid,
    mode: "cricket",
    name: `Cricket • First to ${config.targetLegs} Legs — ${legsScore}`,
    players: config.players,
    targetLegs: config.targetLegs,
    legsScore,
    winner: players[winner].name,
    won: winner === 0,
    result: winner === 0 ? "WIN" : "LOSS",
    marks: players[0].marks,
    darts: players[0].darts,
    bestLeg: ownLegs.length ? Math.min(...ownLegs.map((l) => l.darts)) : null,
    createdAt: Date.now(),
    log: log.join(","),
  };
}

// Match aus user_stats nachspielen, null ohne gespeicherte Darts
export const replayCricket = (match) =>
  match.log ? cricketState(match, match.log.split(",").map(Number)) : null;

// Alle Matches zusammen, immer aus Sicht des Profil-Inhabers
export function summarizeCricket(matches) {
  const total = (key) => matches.reduce((sum, m) => sum + m[key], 0);
  const hits = emptyBoard();
  matches.forEach((match) => {
    const host = replayCricket(match)?.players[0];
    if (host) NUMBERS.forEach((n) => (hits[n] += host.hits[n]));
  });
  return {
    count: matches.length,
    wins: matches.filter((m) => m.won).length,
    mpr: marksPerRound({ marks: total("marks"), darts: total("darts") }),
    bestMpr: Math.max(...matches.map(marksPerRound)),
    hits,
  };
}

// Durchgänge ohne Gegner
export const dartsPerLeg = (match) => match.darts / match.targetLegs;
export function summarizeSoloCricket(matches) {
  const total = (key) => matches.reduce((sum, m) => sum + m[key], 0);
  const legs = total("targetLegs");
  return {
    legs,
    bestLeg: Math.min(...matches.map((m) => m.bestLeg)),
    dartsPerLeg: total("darts") / legs,
    mpr: marksPerRound({ marks: total("marks"), darts: total("darts") }),
  };
}
