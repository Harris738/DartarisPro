// Beendete Matches liegen zuerst auf dem Gerät und werden erst gelöscht, wenn
// Firebase sie bestätigt hat. So gehen sie ohne Internet nicht verloren.
import { auth, db, ref, push, set, get, update } from "./config.js";
import { isOnline, isConnected, onConnectionChange } from "./online.js";
import { toast } from "./ui.js";

const storageKey = (uid) => `fc_outbox_${uid}`;
let sending = false;

// Wartende Einträge: { [id]: { stats, records } }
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
async function sendEntry(uid, id, { stats, records }) {
  if (stats) await set(ref(db, `user_stats/${id}`), stats);
  if (records) {
    const userRef = ref(db, `users/${uid}`);
    const changes = betterRecords((await get(userRef)).val(), records);
    if (Object.keys(changes).length > 0) await update(userRef, changes);
  }
}

function reportSendError(error) {
  console.error("Übertragen fehlgeschlagen:", error);
  if (auth.currentUser && isOnline()) {
    toast("Match konnte noch nicht übertragen werden.", "error");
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
        removeEntry(uid, id);
      } catch (error) {
        reportSendError(error);
      }
    }
  } finally {
    sending = false;
  }
}

// stats: Eintrag für user_stats, records: { highFinish, bestLeg501, bestLeg301 }
export function queueMatch(uid, { stats = null, records = null }) {
  if (!stats && !records) return;
  const id = push(ref(db, "user_stats")).key;
  try {
    writeEntries(uid, { ...pendingEntries(uid), [id]: { stats, records } });
  } catch (error) {
    // Speicher voll oder gesperrt: direkt senden
    console.warn("Match konnte nicht zwischengespeichert werden:", error);
    sendEntry(uid, id, { stats, records }).catch(reportSendError);
    return;
  }
  if (!isOnline()) {
    toast("Offline: Match ist gesichert und wird später übertragen.");
  }
  sendPending(uid);
}

// Nach dem Login und bei jeder neuen Verbindung nachholen, was noch wartet
const sendForCurrentUser = () => {
  if (auth.currentUser && isConnected()) sendPending(auth.currentUser.uid);
};
onConnectionChange(sendForCurrentUser);
auth.onAuthStateChanged(sendForCurrentUser);
