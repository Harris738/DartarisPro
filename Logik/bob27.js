// --- TRAININGSSPIEL BOB'S 27 ---
// Reine Regeln und Auswertung, ohne Oberfläche und Datenbank. Wie bei X01
// besteht ein Spiel aus Einstellungen (config) und allen Aufnahmen (log).
// config: { players, hard }, eine Aufnahme { s } ist die Zahl der Treffer (0 bis 3)
import { decodeLog } from "./game.js";
import { FIELDS, fieldLabel } from "./training.js";
import { t } from "./i18n.js";

export const START_27 = 27;
export const ROUNDS_27 = FIELDS.length;

export const MODES_27 = [
  {
    hard: false,
    label: t("Einfach"),
    text: t("Du spielst immer bis Bull, auch mit Minuspunkten."),
  },
  {
    hard: true,
    label: t("Schwierig"),
    text: t("Bei 0 Punkten oder weniger ist Schluss."),
  },
];

export const doubleLabel = (field) => fieldLabel("doubles", field);
export const doubleValue = (field) => (field === 25 ? 50 : field * 2);
const pointsFor = (field, hits) => doubleValue(field) * (hits || -1);

export function createGame27(config) {
  return {
    config,
    log: [],
    finished: false,
    startScore: START_27,
    activePlayerIndex: 0,
    players: config.players.map((p) => ({
      ...p,
      score: START_27,
      out: false, // nur bei "Schwierig"
      rounds: [], // { field, hits }
    })),
  };
}

// Feld, auf das ein Spieler als Nächstes wirft, null nach dem letzten
export const nextField = (player) => FIELDS[player.rounds.length] ?? null;

// Verbucht drei Darts des aktiven Spielers, danach game.finished prüfen
export function applyVisit27(game, visit) {
  const { players } = game;
  const index = game.activePlayerIndex;
  const player = players[index];
  const field = nextField(player);

  game.log.push({ ...visit, p: index });
  player.score += pointsFor(field, visit.s);
  player.rounds.push({ field, hits: visit.s });
  if (game.config.hard && player.score <= 0) player.out = true;

  // Weiter mit dem nächsten Spieler, der noch dabei ist
  for (let step = 1; step <= players.length; step++) {
    const next = (index + step) % players.length;
    if (!players[next].out && nextField(players[next]) !== null) {
      game.activePlayerIndex = next;
      return;
    }
  }
  game.finished = true;
}

export function replayGame27(config, log) {
  const game = createGame27(config);
  log.forEach((visit) => applyVisit27(game, visit));
  return game;
}

// Werte eines Spielers
export function playerStats27({ rounds, score, out }) {
  const hits = rounds.reduce((sum, r) => sum + r.hits, 0);
  // Bei gleich vielen Treffern das höhere Doppel
  const best = rounds.reduce(
    (top, r) => (r.hits && r.hits >= (top?.hits ?? 0) ? r : top),
    null,
  );
  return {
    score,
    out,
    hits,
    darts: rounds.length * 3,
    bestField: best?.field ?? null,
    lastField: rounds[rounds.length - 1]?.field ?? null,
  };
}

// Die meisten Punkte gewinnen. Wer ausgeschieden ist, steht hinter allen anderen,
// untereinander zählt, wer weiter gekommen ist. null bei Gleichstand.
export function winner27(game) {
  const ranks = game.players.map((p) =>
    p.out ? p.rounds.length - 1000 : p.score,
  );
  const top = Math.max(...ranks);
  const leaders = game.players.filter((_, i) => ranks[i] === top);
  return leaders.length === 1 ? leaders[0] : null;
}

// Gespeichertes Spiel aus user_stats nachspielen
const replays = new WeakMap();
export function replayMatch27(match) {
  if (!replays.has(match)) {
    const players = match.players.map((name) => ({ name }));
    replays.set(
      match,
      replayGame27({ players, hard: match.hard }, decodeLog(match.log)),
    );
  }
  return replays.get(match);
}

// Alle eigenen Spiele zusammen, mit Treffern und Darts je Doppel
export function summarize27(matches) {
  const hosts = matches.map((m) => replayMatch27(m).players[0]);
  const fields = FIELDS.map((field, i) => {
    const played = hosts.map((p) => p.rounds[i]).filter(Boolean);
    return {
      field,
      hits: played.reduce((sum, r) => sum + r.hits, 0),
      darts: played.length * 3,
    };
  });
  return {
    count: hosts.length,
    best: Math.max(...hosts.map((p) => p.score)),
    average: hosts.reduce((sum, p) => sum + p.score, 0) / hosts.length,
    hits: fields.reduce((sum, f) => sum + f.hits, 0),
    darts: fields.reduce((sum, f) => sum + f.darts, 0),
    toBull: hosts.filter((p) => p.rounds.length === ROUNDS_27).length,
    positive: hosts.filter((p) => p.score > 0).length,
    fields,
  };
}
