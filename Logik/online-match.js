// --- MATCHES VON ZWEI GERÄTEN ---
// Einladung, Antwort und Abgleich der Aufnahmen. Das Spiel selbst läuft in
// counter.js, von dort kommen die Funktionen in game.
//
// match_invites/{an}/{von}: { id, name, setup, at }
// live_matches/{id}: { a, b, setup, status, log, done, throw }
//   a hat eingeladen, b wurde eingeladen
//   setup: "501,double,firstto,legs,3"
//   status: "open" (eingeladen), "on" (läuft), "off" (abgelehnt, abgebrochen)
//   log: alle Aufnahmen wie in user_stats, Spieler 0 ist immer a
//   throw: Darts der laufenden Aufnahme, nur zum Zuschauen (shareThrow)
//   done: wer das Ergebnis schon gespeichert hat. Der Letzte löscht das Match.
import {
  db,
  ref,
  get,
  set,
  push,
  update,
  remove,
  onValue,
  runTransaction,
} from "./config.js";
import { esc, toast } from "./ui.js";
import { isOnline, isConnected, onConnectionChange } from "./online.js";
import { t } from "./i18n.js";

const INVITE_MINUTES = 10; // so lange gilt eine Einladung
const isExpired = (at) => Date.now() - at > INVITE_MINUTES * 60000;

let uid = null;
let game = null; // { isBusy, isPlaying, start, save, getLog, adopt, synced, watch, ended }

const isDenied = (error) =>
  /permission.denied/i.test(`${error?.code} ${error?.message}`);

function requireOnline() {
  if (isOnline()) return true;
  toast(t("Dafür brauchst du eine Internetverbindung."), "error");
  return false;
}

const readStorage = (key) => {
  try {
    return JSON.parse(localStorage.getItem(`${key}_${uid}`));
  } catch {
    return null;
  }
};
const writeStorage = (key, value) => {
  try {
    if (value) localStorage.setItem(`${key}_${uid}`, JSON.stringify(value));
    else localStorage.removeItem(`${key}_${uid}`);
  } catch {}
};

// --- EINSTELLUNGEN ---
const packSetup = (s) =>
  [s.startScore, s.outMode, s.lengthMode, s.lengthUnit, s.targetLegs].join(",");

// Kommt vom anderen Gerät, deshalb genau geprüft
function unpackSetup(text) {
  const match =
    /^(301|501|701),(double|single),(firstto|bestof),(legs|sets),([1-9]\d?)$/.exec(
      text,
    );
  if (!match) return null;
  const [, startScore, outMode, lengthMode, lengthUnit, targetLegs] = match;
  return {
    startScore: Number(startScore),
    outMode,
    lengthMode,
    lengthUnit,
    targetLegs: Number(targetLegs),
  };
}

function setupLabel(text) {
  const s = unpackSetup(text);
  const unit = s.lengthUnit === "sets" ? "Set" : "Leg";
  return [
    s.startScore,
    s.outMode === "single" ? "Single Out" : "Double Out",
    `${s.lengthMode === "bestof" ? "Best of" : "First to"} ${s.targetLegs} ${unit}${s.targetLegs === 1 ? "" : "s"}`,
  ].join(" · ");
}

// --- FENSTER ---
function openModal(name, title, setup, buttons) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay fc-confirm om-modal";
  overlay.style.display = "flex";
  overlay.innerHTML = `
    <div class="modal-content" role="dialog" aria-modal="true">
      <div class="om-initial">${esc(name.charAt(0).toUpperCase())}</div>
      <h3>${esc(title)}</h3>
      <p>${esc(setupLabel(setup))}</p>
      <div class="fc-confirm-actions">
        ${buttons
          .map(
            ({ label, isMain }) =>
              `<button type="button" class="${isMain ? "fc-modal-ok" : "fc-modal-cancel"}">${esc(label)}</button>`,
          )
          .join("")}
      </div>
    </div>`;
  overlay
    .querySelectorAll("button")
    .forEach((button, i) => (button.onclick = buttons[i].onClick));
  document.body.appendChild(overlay);
  return overlay;
}

// --- EINLADEN ---
let waiting = null; // { id, uid, name, ownName, setup, at }
let waitingModal = null;
let waitingStatus = null;
let stopWaiting = null;

export async function sendInvite(friend, ownName, settings) {
  if (waiting || !requireOnline()) return;
  const setup = packSetup(settings);
  const { key: id } = push(ref(db, "live_matches"));
  const at = Date.now();
  waiting = { id, uid: friend.uid, name: friend.name, ownName, setup, at };
  showWaiting();
  try {
    await update(ref(db), {
      [`live_matches/${id}`]: {
        a: uid,
        b: friend.uid,
        setup,
        status: "open",
        log: "",
      },
      [`match_invites/${friend.uid}/${uid}`]: {
        id,
        name: ownName.slice(0, 60),
        setup,
        at,
      },
    });
  } catch (error) {
    console.error("Einladung fehlgeschlagen:", error);
    if (waiting?.id === id) closeWaiting();
    toast(t("Die Einladung konnte nicht gesendet werden."), "error");
    return;
  }
  if (waiting?.id === id) watchWaiting();
  else deleteInvite(id, friend.uid); // schon zurückgezogen
}

function showWaiting() {
  writeStorage("fc_invite", waiting);
  waitingModal = openModal(
    waiting.name,
    t("Warte auf {0} …", waiting.name),
    waiting.setup,
    [{ label: t("Einladung zurückziehen"), onClick: withdrawInvite }],
  );
}

// Auch nach dem Neuladen, die Antwort kann inzwischen da sein
function watchWaiting() {
  const invite = waiting;
  const isCurrent = () => waiting === invite;
  const gone = () => {
    if (!isCurrent()) return;
    closeWaiting();
    toast(t("Die Einladung gilt nicht mehr."));
  };
  stopWaiting = onValue(
    ref(db, `live_matches/${invite.id}`),
    (snap) => {
      if (!isCurrent()) return;
      const status = snap.val()?.status;
      waitingStatus = status;
      if (!status) gone();
      else if (status === "on") {
        closeWaiting();
        game.start(
          { id: invite.id, role: "a", uid: invite.uid, base: "" },
          unpackSetup(invite.setup),
          [invite.ownName, invite.name],
        );
      } else if (status === "off") {
        closeWaiting();
        remove(ref(db, `live_matches/${invite.id}`)).catch(console.warn);
        toast(t("{0} hat abgelehnt.", invite.name));
      } else checkWaiting();
    },
    gone,
  );
}

function checkWaiting() {
  if (!waiting || waitingStatus !== "open" || !isExpired(waiting.at)) return;
  toast(t("{0} hat nicht geantwortet.", waiting.name));
  withdrawInvite();
}

function closeWaiting() {
  stopWaiting?.();
  stopWaiting = null;
  waiting = null;
  waitingStatus = null;
  waitingModal?.remove();
  waitingModal = null;
  writeStorage("fc_invite", null);
}

const deleteInvite = (id, to) =>
  update(ref(db), {
    [`live_matches/${id}`]: null,
    [`match_invites/${to}/${uid}`]: null,
  }).catch((error) => console.warn("Einladung nicht gelöscht:", error));

function withdrawInvite() {
  if (!waiting) return;
  const { id, uid: to } = waiting;
  closeWaiting();
  deleteInvite(id, to);
}

// --- EINGELADEN WERDEN ---
let invites = {}; // { [von]: { id, name, setup, at } }
let shownInvite = null;
let inviteModal = null;
let mentionedInvite = null;

// Auch nach jedem Seitenwechsel: Während eines Spiels stört die Einladung nicht
export function checkInvites() {
  if (!game) return;
  const [from, invite] =
    Object.entries(invites)
      .filter(([, { at, setup }]) => !isExpired(at) && unpackSetup(setup))
      .sort(([, x], [, y]) => y.at - x.at)[0] ?? [];
  const isBusy = game.isBusy();
  if (shownInvite && (isBusy || shownInvite !== invite?.id)) closeInvite();
  if (!invite || shownInvite) return;

  const name = String(invite.name || t("Dein Freund")).slice(0, 60);
  if (isBusy) {
    if (game.isPlaying() || mentionedInvite === invite.id) return;
    mentionedInvite = invite.id;
    toast(t("{0} lädt dich ein. Beende zuerst dein laufendes Spiel.", name));
    return;
  }
  shownInvite = invite.id;
  inviteModal = openModal(name, t("{0} lädt dich ein", name), invite.setup, [
    { label: t("Ablehnen"), onClick: () => answer(from, invite, "off") },
    {
      label: t("Annehmen"),
      isMain: true,
      onClick: () => answer(from, invite, "on", name),
    },
  ]);
}

function closeInvite() {
  shownInvite = null;
  inviteModal?.remove();
  inviteModal = null;
}

async function answer(from, invite, status, name) {
  if (!requireOnline()) return;
  const buttons = inviteModal.querySelectorAll("button");
  buttons.forEach((button) => (button.disabled = true));
  try {
    await update(ref(db), {
      [`live_matches/${invite.id}/status`]: status,
      [`match_invites/${uid}/${from}`]: null,
    });
  } catch (error) {
    console.warn("Antwort fehlgeschlagen:", error);
    if (!isDenied(error)) {
      buttons.forEach((button) => (button.disabled = false));
      toast(t("Das hat nicht geklappt. Versuche es noch einmal."), "error");
      return;
    }
    set(ref(db, `match_invites/${uid}/${from}`), null).catch(console.warn);
    if (status === "on") toast(t("Die Einladung gilt nicht mehr."), "error");
    closeInvite();
    return;
  }
  closeInvite();
  if (status !== "on") return;
  withdrawInvite(); // eine eigene, noch offene Einladung
  game.start(
    { id: invite.id, role: "b", uid: from, base: "" },
    unpackSetup(invite.setup),
    [null, name],
  );
}

// --- ABGLEICH ---
// online.base ist der Stand, den zuletzt beide kannten. Weicht nur das eigene
// Gerät davon ab, wird gesendet. Hat der andere etwas geändert, gilt sein Stand.
let link = null; // { online, server, inFlight, isSending, stop }

const VISIT = String.raw`[01]\.(b|\d{1,3})\.[1-3](\.\d)?`;
const LOG = new RegExp(`^(${VISIT}(,${VISIT})*)?$`);

// Auf jedem Gerät ist man selbst Spieler 0, in der Datenbank ist das a
const flip = (log, role) =>
  role === "a" || !log
    ? log
    : log.replace(/(^|,)([01])/g, (_, start, p) => start + (1 - p));

export function openLink(online) {
  closeLink();
  const current = {
    online,
    server: null,
    inFlight: null,
    isSending: false,
    sentThrow: null,
    canShare: true,
  };
  link = current;
  current.stop = onValue(
    ref(db, `live_matches/${online.id}`),
    (snap) => receive(current, snap.val()),
    () => receive(current, null),
  );
}

export function closeLink() {
  link?.stop?.();
  link = null;
}

function receive(current, data) {
  if (link !== current) return;
  if (!data || data.status === "off") {
    closeLink();
    if (data) {
      remove(ref(db, `live_matches/${current.online.id}`)).catch(console.warn);
    }
    game.ended();
    return;
  }
  const log = data.log ?? "";
  if (!LOG.test(log)) return;
  current.server = log;
  current.throw = data.throw;
  syncLog();
  if (link === current) game.watch();
}

// --- ZUSCHAUEN ---
// Die Darts der laufenden Aufnahme: "a.12.b.T20,20" heißt Spieler a, 12 Aufnahmen
// davor, Eingabe b (eigenes Board) oder d (einzelne Darts). Zählt nie zum Spielstand.
const THROW = /^([ab])\.(\d{1,4})\.([bd])\.([A-Za-z0-9,]{0,20})$/;

// state: { visits, input, labels } oder null beim Ziffernblock
export function shareThrow(state) {
  if (!link || link.server === null || !link.canShare || !isConnected()) return;
  const current = link;
  const { id, role } = current.online;
  const text =
    state && [role, state.visits, state.input, state.labels.join(",")].join(".");
  if (text === current.sentThrow) return;
  current.sentThrow = text;
  set(ref(db, `live_matches/${id}/throw`), text).catch((error) => {
    console.warn("Darts nicht gezeigt:", error);
    // Ohne die neue Regel läuft das Match wie vorher weiter
    if (isDenied(error)) current.canShare = false;
    else current.sentThrow = null;
  });
}

// Was der andere gerade wirft, oder null
export function watchThrow(visits) {
  const match = THROW.exec(link?.throw ?? "");
  if (!match) return null;
  const [, role, count, input, labels] = match;
  if (role === link.online.role || Number(count) !== visits) return null;
  return { input, labels: labels ? labels.split(",").slice(0, 3) : [] };
}

// Nach jeder Änderung auf einem der beiden Geräte
export function syncLog() {
  if (!link || link.server === null) return;
  const { online, server, inFlight } = link;
  const { base } = online;
  const log = flip(game.getLog(), online.role);
  online.base = server;
  if (server === log) {
    game.save();
    game.synced();
  } else if (server === base || server === inFlight) {
    game.save();
    send(link);
  } else {
    game.adopt(flip(server, online.role), log !== base);
    game.synced();
  }
}

async function send(current) {
  if (current.isSending) return;
  current.isSending = true;
  let delay = 0;
  try {
    const { committed } = await runTransaction(
      ref(db, `live_matches/${current.online.id}/log`),
      (value) => {
        if (value === null) return null;
        if (link !== current || value !== current.online.base) return undefined;
        current.inFlight = flip(game.getLog(), current.online.role);
        return current.inFlight;
      },
      { applyLocally: false },
    );
    if (!committed) delay = 500;
  } catch (error) {
    console.warn("Aufnahme noch nicht übertragen:", error);
    delay = 3000;
  }
  current.isSending = false;
  current.inFlight = null;
  setTimeout(() => link === current && syncLog(), delay);
}

// --- BEENDEN ---
// Bleibt auf dem Gerät, bis es übertragen ist: { [id]: { role, status } }
let isEnding = false;

// status: "off" (abgebrochen) oder "done" (Ergebnis ist gespeichert)
export function endLink(status) {
  if (!link) return;
  const { id, role } = link.online;
  closeLink();
  writeStorage("fc_online_end", {
    ...readStorage("fc_online_end"),
    [id]: { role, status },
  });
  sendEnds();
}

async function sendEnds() {
  if (isEnding || !uid) return;
  isEnding = true;
  try {
    let next;
    while ((next = Object.entries(readStorage("fc_online_end") || {})[0])) {
      const [id, { role, status }] = next;
      const match = ref(db, `live_matches/${id}`);
      try {
        await update(
          match,
          status === "off" ? { status } : { [`done/${role}`]: true },
        );
        const { done } = (await get(match)).val() || {};
        if (done?.[role === "a" ? "b" : "a"]) await remove(match);
      } catch (error) {
        if (!isDenied(error)) throw error;
        // Das Match gibt es nicht mehr, dann ist nichts zu tun
      }
      const { [id]: sent, ...rest } = readStorage("fc_online_end") || {};
      writeStorage("fc_online_end", Object.keys(rest).length ? rest : null);
    }
  } catch (error) {
    console.warn("Matchende noch nicht übertragen:", error);
  } finally {
    isEnding = false;
  }
}

// --- START ---
// Nach dem Anmelden, aufgerufen von counter.js
export function startOnline(userId, functions) {
  uid = userId;
  game = functions;
  waiting = readStorage("fc_invite");
  if (waiting) {
    showWaiting();
    watchWaiting();
  }
  onValue(
    ref(db, `match_invites/${uid}`),
    (snap) => {
      invites = snap.val() || {};
      checkInvites();
    },
    (error) => console.warn("Einladungen nicht geladen:", error),
  );
  if (isConnected()) sendEnds();
  setInterval(() => {
    checkWaiting();
    if (shownInvite) checkInvites();
  }, 15000);
}

onConnectionChange(() => {
  if (isConnected()) sendEnds();
});
