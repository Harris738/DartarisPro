// --- FREUNDE ---
// Verbunden wird man über einen Freundescode: Code eingeben, Anfrage senden,
// der andere nimmt an. Sichtbar sind nur die Angaben unter profiles/{uid}. Wer
// die Seite nie öffnet, hat keinen Code und veröffentlicht nichts.
//
// profiles/{uid}: { name, photo, avg, code }
// friend_codes/{code}: uid
// friend_requests/{an}/{von}: Zeitpunkt
// friends/{uid}/{freund}: Zeitpunkt, immer bei beiden eingetragen
import { db, ref, get, set, update, onValue } from "./config.js";
import { esc, toast, askConfirm, DEFAULT_AVATAR } from "./ui.js";
import { isOnline } from "./online.js";
import { readCache, writeCache } from "./cache.js";
import { t, decimal, shortDate } from "./i18n.js";

// Ohne 0, O, 1 und I, damit man sich beim Abtippen nicht vertut
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;

let uid = null;
let latest = null; // { name, photo, avg } aus dem eigenen Konto
let own = null; // eigener Eintrag unter profiles, null = noch keiner
let ownCode = null; // auch ohne Internet, vom letzten Mal
let friends = []; // { uid, name, photo, avg, since }
let requests = []; // { uid, name, photo }
let friendsLoaded = false;
let hasFailed = false;
let isCreating = false;
let openFriendUid = null;

const page = document.getElementById("friends-content");
const detail = document.getElementById("friend-content");

const isActive = (viewId) =>
  document.getElementById(viewId).classList.contains("active");
const showCode = (code) => `${code.slice(0, 3)}-${code.slice(3)}`;
const showAverage = (avg) =>
  typeof avg === "number" ? decimal(avg, 1) : "–";

function requireOnline() {
  if (isOnline()) return true;
  toast(t("Dafür brauchst du eine Internetverbindung."), "error");
  return false;
}

function saveFailed(error) {
  console.error("Freunde: Speichern fehlgeschlagen:", error);
  toast(t("Das hat nicht geklappt. Versuche es noch einmal."), "error");
}

function loadFailed(error) {
  console.warn("Freunde konnten nicht geladen werden:", error);
  hasFailed = true;
  renderLists();
}

// --- DATEN ---
// Nach dem Anmelden, aufgerufen von app.js
export function startFriends(userId) {
  uid = userId;
  const cached = readCache(uid, "friends");
  friends = cached?.friends || [];
  ownCode = cached?.code || null;
  let isListening = false;
  onValue(
    ref(db, `profiles/${uid}`),
    (snap) => {
      own = snap.val();
      if (!own?.code) return;
      hasFailed = false;
      ownCode = own.code;
      saveCache();
      syncOwnProfile();
      renderCode();
      if (isListening) return;
      isListening = true;
      onValue(ref(db, `friends/${uid}`), loadFriends, loadFailed);
      onValue(ref(db, `friend_requests/${uid}`), loadRequests, loadFailed);
    },
    loadFailed,
  );
}

const saveCache = () => writeCache(uid, "friends", { code: ownCode, friends });

// Name, Bild und Average für Freunde aktuell halten
export function updateOwnProfile(values) {
  latest = values;
  syncOwnProfile();
}

function syncOwnProfile() {
  if (!own?.code || !latest) return;
  const changes = {};
  for (const [key, value] of Object.entries(latest)) {
    if ((own[key] ?? null) !== value) changes[key] = value;
  }
  if (Object.keys(changes).length === 0) return;
  own = { ...own, ...changes };
  update(ref(db, `profiles/${uid}`), changes).catch((error) =>
    console.warn("Profil für Freunde nicht aktualisiert:", error),
  );
}

function newCode() {
  const random = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return Array.from(random, (n) => CODE_CHARS[n % CODE_CHARS.length]).join("");
}

// Beim ersten Öffnen der Seite
async function createOwnProfile() {
  if (isCreating || own?.code || !latest || !isOnline()) return;
  isCreating = true;
  try {
    const existing = (await get(ref(db, `profiles/${uid}`))).val();
    if (existing?.code) return;
    const code = newCode();
    // Schlägt fehl, falls es den Code schon gibt. Beim nächsten Öffnen kommt
    // ein neuer, bei über einer Milliarde Möglichkeiten praktisch nie nötig.
    await set(ref(db, `friend_codes/${code}`), uid);
    await set(ref(db, `profiles/${uid}`), { ...latest, code });
  } catch (error) {
    loadFailed(error);
  } finally {
    isCreating = false;
  }
}

async function loadFriends(snap) {
  const since = snap.val() || {};
  const loaded = await Promise.all(
    Object.entries(since).map(async ([id, time]) => {
      const known = friends.find((friend) => friend.uid === id);
      try {
        const profile = (await get(ref(db, `profiles/${id}`))).val() || {};
        const { name, photo, avg } = profile;
        return { uid: id, since: time, name, photo, avg };
      } catch (error) {
        console.warn("Freund nicht geladen:", error);
        return { ...known, uid: id, since: time };
      }
    }),
  );
  friends = loaded.sort((a, b) =>
    (a.name || "").localeCompare(b.name || "", "de"),
  );
  friendsLoaded = true;
  saveCache();
  renderLists();
  if (isActive("view-friend")) openFriend();
}

async function loadRequests(snap) {
  const load = async (id, key) =>
    (await get(ref(db, `profiles/${id}/${key}`))).val();
  requests = await Promise.all(
    Object.keys(snap.val() || {}).map(async (id) => {
      try {
        const [name, photo] = await Promise.all([
          load(id, "name"),
          load(id, "photo"),
        ]);
        return { uid: id, name, photo };
      } catch {
        return { uid: id };
      }
    }),
  );
  const badge = document.getElementById("friends-badge");
  badge.innerText = requests.length;
  badge.hidden = requests.length === 0;
  renderLists();
}

async function sendRequest(input) {
  const code = input.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length !== CODE_LENGTH) {
    toast(t("Ein Freundescode hat 6 Zeichen, zum Beispiel K7M-4QX."), "error");
    return;
  }
  if (!requireOnline()) return;
  if (code === ownCode) {
    toast(t("Das ist dein eigener Code."), "error");
    return;
  }
  try {
    const id = (await get(ref(db, `friend_codes/${code}`))).val();
    if (!id) {
      toast(t("Diesen Code gibt es nicht."), "error");
      return;
    }
    if (friends.some((friend) => friend.uid === id)) {
      toast(t("Ihr seid schon Freunde."));
      return;
    }
    input.value = "";
    // Hat der andere schon angefragt, seid ihr damit verbunden
    if (requests.some((request) => request.uid === id)) {
      await acceptRequest(id);
      return;
    }
    await set(ref(db, `friend_requests/${id}/${uid}`), Date.now());
    toast(t("Anfrage gesendet!"));
  } catch (error) {
    saveFailed(error);
  }
}

async function acceptRequest(id) {
  const now = Date.now();
  try {
    await update(ref(db), {
      [`friends/${uid}/${id}`]: now,
      [`friends/${id}/${uid}`]: now,
      [`friend_requests/${uid}/${id}`]: null,
    });
    toast(t("Ihr seid jetzt Freunde!"));
  } catch (error) {
    saveFailed(error);
  }
}

const declineRequest = (id) =>
  set(ref(db, `friend_requests/${uid}/${id}`), null).catch(saveFailed);

async function removeFriend() {
  const friend = friends.find(({ uid: id }) => id === openFriendUid);
  if (!friend || !requireOnline()) return;
  const confirmed = await askConfirm(
    t("{0} wirklich entfernen?", friend.name || t("Freund")),
    t("Entfernen"),
    t("Abbrechen"),
  );
  if (!confirmed) return;
  const id = friend.uid;
  try {
    // Alte Anfragen mitlöschen, sonst könnte man damit wieder verbunden werden
    await update(ref(db), {
      [`friends/${uid}/${id}`]: null,
      [`friends/${id}/${uid}`]: null,
      [`friend_requests/${uid}/${id}`]: null,
      [`friend_requests/${id}/${uid}`]: null,
    });
    toast(t("{0} wurde entfernt.", friend.name || t("Freund")));
    if (isActive("view-friend")) window.showView("view-friends");
  } catch (error) {
    saveFailed(error);
  }
}

async function shareCode() {
  if (!ownCode) return;
  const link = location.origin + location.pathname;
  const text = t("Mein Freundescode in Dartaris Pro: {0}\n{1}", showCode(ownCode), link);
  try {
    if (navigator.share) {
      await navigator.share({ text });
    } else {
      await navigator.clipboard.writeText(text);
      toast(t("Code kopiert!"));
    }
  } catch (error) {
    if (error.name !== "AbortError") {
      toast(t("Teilen ging nicht. Schick den Code einfach selbst."), "error");
    }
  }
}

// --- ANSICHT ---
// Bilder kommen von anderen Nutzern: nur hochgeladene und die von Google
const SAFE_PHOTO =
  /^(data:image\/(jpeg|png|webp);base64,|https:\/\/[a-z0-9-]+\.googleusercontent\.com\/)/;
const avatar = (photo) =>
  `<img class="fr-avatar" alt="" src="${esc(SAFE_PHOTO.test(photo) ? photo : DEFAULT_AVATAR)}" />`;
const nameOf = (person) => esc(person.name || t("Unbekannt"));

page.innerHTML = `
  <div class="st-card">
    <div class="st-label">${t("Dein Freundescode")}</div>
    <div class="fr-code">
      <b id="friends-code">…</b>
      <button type="button" data-share>${t("Teilen")}</button>
    </div>
  </div>
  <form class="st-card">
    <label class="st-label" for="friends-input">${t("Freund hinzufügen")}</label>
    <div class="fr-add">
      <input type="text" id="friends-input" placeholder="${t("Code eingeben")}" maxlength="9" autocomplete="off" autocapitalize="characters" spellcheck="false" />
      <button type="submit" class="gold">${t("Anfragen|Knopf")}</button>
    </div>
  </form>
  <div id="friends-lists"></div>`;

function renderCode() {
  document.getElementById("friends-code").innerText = ownCode
    ? showCode(ownCode)
    : "…";
}

function renderLists() {
  const requestList = requests
    .map(
      (request) => `
      <div class="st-card">
        <div class="fr-person">
          ${avatar(request.photo)}
          <div><b>${nameOf(request)}</b><span class="st-label">${t("möchte dein Freund sein")}</span></div>
        </div>
        <div class="fr-buttons">
          <button type="button" data-decline="${esc(request.uid)}">${t("Ablehnen")}</button>
          <button type="button" class="gold" data-accept="${esc(request.uid)}">${t("Annehmen")}</button>
        </div>
      </div>`,
    )
    .join("");

  const friendList = friends
    .map(
      (friend) => `
      <button type="button" class="fr-person" data-friend="${esc(friend.uid)}">
        ${avatar(friend.photo)}
        <span><b>${nameOf(friend)}</b><span class="st-label">${t("Freund seit {0}", shortDate(friend.since))}</span></span>
        <span class="fr-average"><b>${showAverage(friend.avg)}</b><span class="st-label">Average</span></span>
      </button>`,
    )
    .join("");

  let emptyText =
    t("Teile deinen Code oder gib den eines Freundes ein. Ihr seid verbunden, sobald die Anfrage angenommen ist.");
  let emptyTitle = t("Noch keine Freunde");
  if (hasFailed || (!isOnline() && !friendsLoaded)) {
    emptyTitle = t("Freunde");
    emptyText = isOnline()
      ? t("Deine Freunde konnten nicht geladen werden.")
      : t("Ohne Internet lassen sich deine Freunde nicht laden.");
  }

  document.getElementById("friends-lists").innerHTML =
    (requestList ? `<h3>${t("Anfragen")}</h3>${requestList}` : "") +
    (friendList
      ? `<h3>${t("Freunde")}</h3><div class="st-card fr-list">${friendList}</div>`
      : `<h3>${emptyTitle}</h3><div class="st-card st-label">${emptyText}</div>`);
}

// Von showView() aufgerufen
export function openFriends() {
  if (!uid) return;
  renderCode();
  renderLists();
  createOwnProfile();
  // Der Average der Freunde kann sich inzwischen geändert haben
  if (own?.code && isOnline()) {
    get(ref(db, `friends/${uid}`)).then(loadFriends).catch(loadFailed);
  }
}

export function openFriend() {
  const friend = friends.find(({ uid: id }) => id === openFriendUid);
  if (!friend) {
    // Der andere hat die Verbindung gerade gelöst
    window.showView("view-friends");
    return;
  }
  detail.innerHTML = `
    <div class="st-card fr-profile">
      ${avatar(friend.photo)}
      <b>${nameOf(friend)}</b>
      <span class="st-label">${t("Freund seit {0}", shortDate(friend.since))}</span>
    </div>
    <div class="st-card fr-value"><span>Average</span><b>${showAverage(friend.avg)}</b></div>
    <button type="button" class="primary-gold-btn fr-invite" data-invite>${t("Zum Match einladen")}</button>
    <button type="button" class="fr-remove" data-remove>${t("Freund entfernen")}</button>`;
}

page.addEventListener("submit", (event) => {
  event.preventDefault();
  sendRequest(document.getElementById("friends-input"));
});

page.addEventListener("click", (event) => {
  const { dataset } = event.target.closest("button") ?? {};
  if (!dataset) return;
  if ("share" in dataset) shareCode();
  else if (dataset.accept && requireOnline()) acceptRequest(dataset.accept);
  else if (dataset.decline && requireOnline()) declineRequest(dataset.decline);
  else if (dataset.friend) {
    openFriendUid = dataset.friend;
    window.showView("view-friend");
  }
});

detail.addEventListener("click", (event) => {
  if (event.target.closest("[data-remove]")) removeFriend();
  if (event.target.closest("[data-invite]")) {
    const friend = friends.find(({ uid: id }) => id === openFriendUid);
    if (friend) {
      window.openOnlineSetup({ uid: friend.uid, name: friend.name || t("Freund") });
    }
  }
});
