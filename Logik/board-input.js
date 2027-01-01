// --- AUFNAHMEN VOM EIGENEN BOARD: REGELN ---
// Ohne Oberfläche und Datenbank. Das Board meldet alle Darts der laufenden
// Aufnahme. Solange sie stecken, lassen sie sich ändern. Sind alle gezogen,
// beginnt am Board die nächste Aufnahme, dann wird die vorige eingetragen.
//
// live: { visit, darts, lastVisit, lastDarts }
// darts: "T20/-4/103,5/-30/88", also Feld und Lage in Millimetern ab dem Bull

export const NUMBERS = [
  20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5,
];
// Nach einem Neustart zählt das Board ab der Uhrzeit weiter, also viel höher
const RESTART_GAP = 1000;

export function createDart(number, times) {
  let label = "0";
  if (number === 25) label = times === 2 ? "Bull" : "SB";
  else if (number) label = `${["", "", "D", "T"][times]}${number}`;
  return {
    points: number * times,
    isDouble: times === 2 && number > 0,
    label,
  };
}

// text: „T20/x/y“ vom Board oder nur das Feld
export function parseDart(text) {
  const [field, x, y] = text.split("/");
  const match = /^([DT]?)(\d{1,2})$/.exec(field);
  let dart = createDart(0, 1);
  if (field === "Bull") dart = createDart(25, 2);
  else if (field === "SB") dart = createDart(25, 1);
  else if (match && Number(match[2]) >= 1 && Number(match[2]) <= 20) {
    dart = createDart(Number(match[2]), { D: 2, T: 3 }[match[1]] ?? 1);
  }
  const position = [Number(x), Number(y)];
  return position.every(Number.isFinite) ? { ...dart, position } : dart;
}

export const parseDarts = (text) =>
  text ? text.split(",").map(parseDart) : [];

// visit: Nummer der Aufnahme am Board, die gerade gezeigt wird
// done: Nummer der letzten eingetragenen, sie zählt nicht noch einmal
// tried: gezogen, wartet aber noch auf eine Antwort oder auf OK
// entries: { dart, index, seen, isFixed, isRemoved }, ohne index von Hand ergänzt.
// seen: was das Board erkannt hat, bleibt auch nach einer Korrektur erhalten
// isBlind: zurückgenommen, ohne zu wissen, was das Board erkannt hatte
export const createVisit = (done = 0) => ({
  visit: null,
  done,
  tried: 0,
  entries: [],
  last: null,
  isCorrecting: false,
  isBlind: false,
});

const shown = (state) => state.entries.filter((entry) => !entry.isRemoved);

export const visitDarts = (state) =>
  shown(state)
    .slice(0, 3)
    .map((entry) => entry.dart);

export const waitsForOk = (state) =>
  state.isCorrecting || (state.visit !== null && state.tried === state.visit);

function merge(state, text) {
  parseDarts(text).forEach((dart, index) => {
    const entry = state.entries.find((known) => known.index === index);
    if (!entry) state.entries.push({ dart, index, seen: dart });
    else {
      entry.seen = dart;
      if (!entry.isFixed) entry.dart = dart;
    }
  });
}

// Übernimmt den Stand vom Board. book() trägt die gezogene Aufnahme ein.
// Liefert "ignored" (nicht dran gewesen) oder "lost" (Aufnahmen verpasst).
export function syncVisit(state, live, { isOwnTurn, isBusy, book }) {
  if (!live || isBusy) return null;
  state.visit ??= live.visit;
  let message = null;
  if (live.visit !== state.visit) {
    const isLast = live.lastVisit === state.visit;
    const gap = live.visit - state.visit;
    // lastVisit 0: Das Board hat gerade neu gestartet
    const isGap = gap > 0 && gap < RESTART_GAP && live.lastVisit > 0;
    if (state.visit === state.done) {
      if (gap > 1 && isGap) message = "lost";
    } else if (!isOwnTurn || state.isCorrecting) {
      if (isLast && live.lastDarts) message = "ignored";
    } else {
      if (state.tried === state.visit) return null;
      if (isLast) merge(state, live.lastDarts);
      if (isLast && visitDarts(state).length > 0) {
        state.tried = state.visit;
        book();
        return null;
      }
      if (!isLast && (isGap || state.entries.length > 0)) message = "lost";
    }
    state.visit = live.visit;
    if (!state.isCorrecting) state.entries = [];
  }
  if (!isOwnTurn) state.entries = [];
  else if (!state.isCorrecting && state.visit !== state.done) {
    merge(state, live.darts);
  }
  return message;
}

// Die gezeigten Darts und was entfernt wurde, für die Statistik zum Board
export function visitEntries(state) {
  const used = shown(state).slice(0, 3);
  return state.entries
    .filter((entry) => (entry.isRemoved ? entry.seen : used.includes(entry)))
    .map(({ dart, seen, isRemoved }) => ({ dart, seen, isRemoved }));
}

// Die Aufnahme ist eingetragen, vom Board oder mit OK
export function commitVisit(state) {
  state.last = visitDarts(state).length > 0 ? visitEntries(state) : [];
  const isFromBoard = state.entries.some((entry) => entry.index !== undefined);
  if (isFromBoard || state.tried === state.visit) state.done = state.visit;
  state.entries = [];
  state.isCorrecting = false;
  state.isBlind = false;
}

// Rückgängig: Die letzte Aufnahme steht wieder da und lässt sich ändern.
// Was gerade am Board steckt, gehört dann schon zur nächsten.
export function undoVisitDarts(state, live) {
  const { last } = state;
  state.last = null;
  state.entries = [];
  state.isCorrecting = false;
  state.isBlind = !last;
  if (state.visit !== null && state.tried === state.visit) {
    state.done = state.visit;
  } else if (live?.darts && state.done === live.visit) {
    state.done = 0; // mit OK eingetragen, die Darts stecken noch
    return;
  }
  if (last?.length > 0) {
    state.entries = last;
    state.isCorrecting = true;
  } else if (live?.darts) state.isCorrecting = true;
}

export function setVisitDart(state, position, dart) {
  const entry = shown(state)[position];
  if (entry) Object.assign(entry, { dart, isFixed: true });
  else state.entries.push({ dart });
}

export function removeVisitDart(state, position) {
  const entry = shown(state)[position];
  if (!entry) return;
  if (!entry.seen) {
    state.entries.splice(state.entries.indexOf(entry), 1);
  } else entry.isRemoved = true;
}

// Fehlversuche auf Doppel: Darts, die in der Nähe des passenden Doppels stecken.
// Weiter weg war es ein Dart zum Stellen. Steckt keiner, ist die Lage unbekannt,
// das zählt als Versuch, außer bei 50.
const NEAR_DOUBLE = 60; // Millimeter bis zur Mitte des Doppels
const NEAR_BULL = 45;
function isDoubleAttempt(rest, dart) {
  const isBull = rest === 50;
  if (!isBull && (rest > 40 || rest % 2)) return false;
  const place = dartPosition(dart);
  if (!place) return !isBull;
  const target = isBull ? [0, 0] : dartPosition(createDart(rest / 2, 2));
  const distance = Math.hypot(place[0] - target[0], place[1] - target[1]);
  return distance <= (isBull ? NEAR_BULL : NEAR_DOUBLE);
}

export function countMissedDoubles(score, darts) {
  let rest = score;
  let missed = 0;
  for (const dart of darts) {
    const isAttempt = isDoubleAttempt(rest, dart);
    rest -= dart.points;
    if (rest === 0 && dart.isDouble) break;
    if (isAttempt) missed++;
    if (rest <= 1) break; // überworfen
  }
  return missed;
}

// Lage auf der Scheibe, bei Darts von Hand die Mitte des Feldes
export function dartPosition({ label, position }) {
  if (position) return position;
  if (label === "0") return null;
  if (label === "Bull") return [0, 0];
  if (label === "SB") return [0, 11];
  const radius = { D: 166, T: 103 }[label[0]] ?? 135;
  const angle =
    (NUMBERS.indexOf(Number(label.replace(/\D/g, ""))) * Math.PI) / 10;
  return [radius * Math.sin(angle), radius * Math.cos(angle)];
}
