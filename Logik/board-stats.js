// --- STATISTIK ZUM EIGENEN BOARD ---
// Ohne Oberfläche und Datenbank. Jede Aufnahme mit dem Board merkt sich ihre
// Darts als Text (visit.t), im Match stehen sie unter boardDarts: ein Eintrag pro
// Aufnahme des Profil-Inhabers, mit ; getrennt, leer bei anderer Eingabe.
//
// T20/-4/103      richtig erkannt, Lage in Millimetern ab dem Bull
// 20<T20/-4/103   korrigiert: erkannt war T20, richtig ist 20
// +20             nicht erkannt, von Hand ergänzt
// -T5/12/90       zu viel erkannt, entfernt
// 0 oder 20       ohne Lage und ohne Fehler, zum Beispiel ein Abpraller
// @Sekunden:      steht vor Aufnahmen mit einer Korrektur

const withPosition = ({ label, position }) =>
  position ? `${label}/${position.map(Math.round).join("/")}` : label;

// entries: { dart, seen, isRemoved }, seen ist der vom Board erkannte Dart.
// misses: Darts, die nicht stecken. canMiss: Fehlt ein Dart, ist es ein Fehler.
export function describeVisit(entries, { misses, canMiss, now }) {
  let isCorrected = false;
  const correction = (text) => {
    isCorrected = true;
    return text;
  };
  const texts = entries.map(({ dart, seen, isRemoved }) => {
    if (isRemoved) return correction(`-${withPosition(seen)}`);
    if (!seen) {
      const isMissed = canMiss && dart.label !== "0";
      return isMissed ? correction(`+${dart.label}`) : dart.label;
    }
    if (seen.label === dart.label) return withPosition(seen);
    return correction(`${dart.label}<${withPosition(seen)}`);
  });
  texts.push(...Array(misses).fill("0"));
  const time = isCorrected ? `@${Math.floor(now / 1000)}:` : "";
  return time + texts.join(",");
}

// Für den Eintrag in user_stats, null ohne Aufnahmen mit dem Board
export function encodeBoardDarts(log) {
  const own = log.filter((visit) => visit.p === 0);
  if (!own.some((visit) => visit.t)) return null;
  return own.map((visit) => visit.t ?? "").join(";");
}

function parseEntry(text) {
  const kind = { "+": "missed", "-": "extra" }[text[0]];
  const [label, seenText] = (kind ? text.slice(1) : text).split("<");
  const [field, x, y] = (seenText ?? label).split("/");
  const position = y === undefined ? null : [Number(x), Number(y)];
  if (kind === "missed") return { kind, label, seen: null, position: null };
  if (kind === "extra") return { kind, label: null, seen: field, position };
  if (seenText) return { kind: "wrong", label, seen: field, position };
  return { kind: position ? "right" : "unknown", label: field, seen: field, position };
}

// Ein Eintrag pro Aufnahme, null ohne Board: { time, darts }
export function decodeBoardDarts(text) {
  return text.split(";").map((visit) => {
    if (!visit) return null;
    const [, time, darts] = /^(?:@(\d+):)?(.*)$/.exec(visit);
    return {
      time: time ? Number(time) * 1000 : null,
      darts: darts.split(",").map(parseEntry),
    };
  });
}

export function summarizeBoard(matches) {
  const all = matches
    .filter((match) => match.boardDarts)
    .flatMap((match) => decodeBoardDarts(match.boardDarts))
    .filter(Boolean)
    .flatMap((visit) => visit.darts);
  const count = (list, test) => list.filter(test).length;
  const thrown = all.filter((dart) => dart.kind !== "extra");

  const fields = new Map();
  thrown.forEach(({ label }) => {
    if (label !== "0") fields.set(label, (fields.get(label) || 0) + 1);
  });
  const mixups = new Map();
  all.forEach(({ kind, seen, label }) => {
    if (kind !== "wrong") return;
    const key = `${seen}<${label}`;
    mixups.set(key, (mixups.get(key) || 0) + 1);
  });
  const ranked = (map) => [...map].sort((a, b) => b[1] - a[1]);

  const wrong = count(all, (dart) => dart.kind === "wrong");
  const missed = count(all, (dart) => dart.kind === "missed");
  const extra = count(all, (dart) => dart.kind === "extra");
  const right = count(all, (dart) => dart.kind === "right");
  return {
    darts: thrown.length,
    // Bei einem falschen Feld stimmt auch die gemeldete Lage nicht
    positions: all.filter((d) => d.kind === "right").map((d) => d.position),
    trebles: count(thrown, ({ label }) => label[0] === "T"),
    doubles: count(thrown, ({ label }) => label[0] === "D" || label === "Bull"),
    misses: count(thrown, ({ label }) => label === "0"),
    fields: ranked(fields),
    recognition: {
      total: right + wrong + missed + extra,
      right,
      wrong,
      missed,
      extra,
      mixups: ranked(mixups).map(([key, times]) => {
        const [seen, label] = key.split("<");
        return { seen, label, times };
      }),
    },
  };
}
