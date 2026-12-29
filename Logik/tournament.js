// --- TURNIERSPIELE ---
// Reine Regeln ohne Oberfläche und Datenbank: Sieger, Weiterkommen und was nach
// einem im Counter gespielten Match im Turnier einzutragen ist.
import { createGame, applyVisit } from "./game.js";

// Ab wann beim Spielen eine Bestleistung zählt
const HIGH_FINISH = 100;
const SHORT_LEG = 18; // Darts, nur bei 501

// Firebase verbietet . # $ [ ] / in Schlüsseln
export const recordKey = (name) =>
  name.replace(
    /[.#$[\]/%]/g,
    (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase(),
  );

// Sieger eines Matches. null, solange ein Ergebnis fehlt oder Gleichstand ist.
export function getWinner(m) {
  const s1 = parseInt(m.s1),
    s2 = parseInt(m.s2);
  if (isNaN(s1) || isNaN(s2) || s1 === s2) return null;
  return s1 > s2 ? m.p1 : m.p2;
}

const isFilled = (value) => value !== "" && value !== undefined;
const hasScore = (m) => isFilled(m.s1) && isFilled(m.s2);
const isRealPlayer = (name) => !!name && name !== "?" && name !== "FREILOS";

// Offen: beide Spieler stehen fest, das Ergebnis fehlt noch
export const isPlayable = (m) =>
  isRealPlayer(m.p1) && isRealPlayer(m.p2) && !hasScore(m);

// Bestleistungen je Spieler aus dem Wurfverlauf eines X01-Matches
export function matchHighlights(config, log) {
  const game = createGame(config);
  const result = config.players.map(() => ({ m180: 0, hf: 0, sl: 0 }));
  let darts = config.players.map(() => 0);
  log.forEach((visit) => {
    const index = game.activePlayerIndex;
    const own = result[index];
    darts[index] += visit.d || 3;
    if (!visit.b && visit.s === 180) own.m180++;
    const outcome = applyVisit(game, visit);
    if (outcome === "score" || outcome === "bust") return;
    // Leg gewonnen
    if (visit.s >= HIGH_FINISH) own.hf++;
    if (config.startScore === 501 && darts[index] <= SHORT_LEG) own.sl++;
    darts = darts.map(() => 0);
  });
  return result;
}

// Ergebnis eines beendeten Counter-Matches für das Turnier.
// config.tournament: { eventId, path, p1, p2, ... }
export function tournamentResult(game) {
  const { eventId, eventName, path, p1, p2 } = game.config.tournament;
  const highlights = matchHighlights(game.config, game.log);
  const index = (name) => game.players.findIndex((p) => p.name === name);
  const score = ({ sets, legs }) => (game.lengthUnit === "sets" ? sets : legs);
  return {
    eventId,
    eventName,
    path,
    p1,
    p2,
    // Als Text, wie bei der Eingabe von Hand
    s1: String(score(game.players[index(p1)])),
    s2: String(score(game.players[index(p2)])),
    records: {
      [recordKey(p1)]: highlights[index(p1)],
      [recordKey(p2)]: highlights[index(p2)],
    },
  };
}

// Änderungen am Turnier als { Pfad: Wert }. {} wenn das Ergebnis schon
// eingetragen ist, null wenn es nicht mehr passt (z. B. Finaltag abgebrochen).
export function resultChanges(event, id, result) {
  if (event.applied?.[id]) return {};
  const { path, p1, p2, s1, s2 } = result;
  const match = path.split("/").reduce((node, key) => node?.[key], event);
  if (!match || match.p1 !== p1 || match.p2 !== p2 || hasScore(match)) {
    return null;
  }
  if (path.startsWith("finals/") && !event.finals.unlocked) return null;

  // applied verhindert, dass Bestleistungen beim erneuten Senden doppelt zählen
  const changes = {
    [`${path}/s1`]: s1,
    [`${path}/s2`]: s2,
    [`applied/${id}`]: true,
  };
  const winner = getWinner(result);
  const [area, key, index] = path.split("/");
  if (area === "koRounds") {
    const next = `Runde_${parseInt(key.split("_")[1]) + 1}`;
    if (event.koRounds[next]) {
      const slot = index % 2 === 0 ? "p1" : "p2";
      changes[`koRounds/${next}/${Math.floor(index / 2)}/${slot}`] = winner;
    }
  } else if (key === "semi1" || key === "semi2") {
    changes[`finals/final/${key === "semi1" ? "p1" : "p2"}`] = winner;
  }

  if (event.mode !== "knockout") {
    Object.entries(result.records).forEach(([player, values]) => {
      Object.entries(values).forEach(([type, count]) => {
        if (!count) return;
        const old = parseInt(event.playerRecords?.[player]?.[type]) || 0;
        changes[`playerRecords/${player}/${type}`] = old + count;
      });
    });
  }
  return changes;
}
