// Beendete Matches liegen zuerst auf dem Gerät und werden erst gelöscht, wenn
// Firebase sie bestätigt hat. So gehen sie ohne Internet nicht verloren.
import { auth, db, ref, push, set, get, update } from "./config.js";
import { isOnline, isConnected, onConnectionChange } from "./online.js";
import { toast } from "./ui.js";
import { resultChanges } from "./tournament.js";
import { t } from "./i18n.js";

const storageKey = (uid) => `fc_outbox_${uid}`;
let sending = false;

// Wartende Einträge: { [id]: { stats, records, tournament } }
export function pendingEntries(uid) {
  try {
    return JSON.parse(localStorage.getItem(storageKey(uid))) || {};
  } catch {
    return {};
  }
}

function writeEntries(uid, entries) {
  localStorage.setItem(storageKey(uid), JSON.stringify(entries));
  window.dispatchEvent(new Event("outboxchange"));
}

function removeEntry(uid, id) {
  const entries = pendingEntries(uid);
  delete entries[id];
  writeEntries(uid, entries);
}

// Liefert nur die Rekorde, die besser sind als die im Profil
export function betterRecords(profile, records) {
  const changes = {};
  Object.entries(records || {}).forEach(([key, value]) => {
    const old = profile?.[key];
    // Beim Finish ist mehr besser, beim besten Leg weniger
    if (!old || (key === "highFinish" ? value > old : value < old)) {
      changes[key] = value;
    }
  });
  return changes;
}

// Die feste id sorgt dafür, dass wiederholtes Senden nichts doppelt anlegt
async function sendEntry(uid, id, { stats, records, tournament }) {
  if (stats) await set(ref(db, `user_stats/${id}`), stats);
  if (records) {
    const userRef = ref(db, `users/${uid}`);
    const changes = betterRecords((await get(userRef)).val(), records);
    if (Object.keys(changes).length > 0) await update(userRef, changes);
  }
  if (tournament) await sendTournamentResult(id, tournament);
}

// Trägt ein Turnierspiel ein. Passt es nicht mehr zum Turnier, wird es
// verworfen und gemeldet, statt etwas zu überschreiben.
async function sendTournamentResult(id, result) {
  const eventRef = ref(db, `all_events/${result.eventId}`);
  let event = null;
  try {
    event = (await get(eventRef)).val();
  } catch (error) {
    // Gelöschte Turniere darf man laut Firebase-Regeln nicht mehr lesen
    if (!/permission.denied/i.test(`${error.code} ${error.message}`)) {
      throw error;
    }
  }
  const changes = event && resultChanges(event, id, result);
  if (!changes) {
    toast(
      t("{0} – {1} {2}:{3} passt nicht mehr zum Turnier und wurde nicht eingetragen.", result.p1, result.p2, result.s1, result.s2),
      "error",
    );
  } else if (Object.keys(changes).length > 0) {
    await update(eventRef, changes);
  }
}

function reportSendError(error) {
  console.error("Übertragen fehlgeschlagen:", error);
  if (auth.currentUser && isOnline()) {
    toast(t("Match konnte noch nicht übertragen werden."), "error");
  }
}

export async function sendPending(uid) {
  if (sending) return;
  sending = true;
  const tried = new Set();
  const nextId = () =>
    Object.keys(pendingEntries(uid)).find((id) => !tried.has(id));
  try {
    for (let id = nextId(); id; id = nextId()) {
      tried.add(id);
      try {
        await sendEntry(uid, id, pendingEntries(uid)[id]);
        const { tournament } = pendingEntries(uid)[id];
        removeEntry(uid, id);
        if (tournament) {
          window.dispatchEvent(
            new CustomEvent("tournamentresult", { detail: tournament.eventId }),
          );
        }
      } catch (error) {
        reportSendError(error);
      }
    }
  } finally {
    sending = false;
  }
}

// stats: Eintrag für user_stats, records: { highFinish, bestLeg501 } (auch 301, 701),
// tournament: Ergebnis aus tournamentResult()
export function queueMatch(
  uid,
  { stats = null, records = null, tournament = null },
) {
  if (!stats && !records && !tournament) return;
  const entry = { stats, records, tournament };
  const id = push(ref(db, "user_stats")).key;
  try {
    writeEntries(uid, { ...pendingEntries(uid), [id]: entry });
  } catch (error) {
    // Speicher voll oder gesperrt: direkt senden
    console.warn("Match konnte nicht zwischengespeichert werden:", error);
    sendEntry(uid, id, entry).catch(reportSendError);
    return;
  }
  if (!isOnline()) {
    toast(t("Offline: Match ist gesichert und wird später übertragen."));
  }
  sendPending(uid);
}

// Nach dem Login und bei jeder neuen Verbindung nachholen, was noch wartet
const sendForCurrentUser = () => {
  if (auth.currentUser && isConnected()) sendPending(auth.currentUser.uid);
};
onConnectionChange(sendForCurrentUser);
auth.onAuthStateChanged(sendForCurrentUser);
