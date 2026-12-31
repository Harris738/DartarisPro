// --- EINSTELLUNGEN UND KONTO ---
// Zeigt, womit man registriert ist, und ändert Name, E-Mail und Passwort. Mit
// Google verwaltet man E-Mail und Passwort dort, die Felder fehlen dann.
import { auth, db, ref, get, set, update, ownEntries, googleProvider } from "./config.js";
import {
  EmailAuthProvider,
  deleteUser,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  updatePassword,
  updateProfile,
  verifyBeforeUpdateEmail,
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { esc, toast, askForm } from "./ui.js";
import { isOnline } from "./online.js";
import { appVersion } from "./pwa.js";

const MAX_NAME = 30;
const MIN_PASSWORD = 6;
const CHUNK = 200; // so viele Einträge löscht eine Anfrage

const settings = document.getElementById("settings-content");
const account = document.getElementById("account-content");

const hasProvider = (id) =>
  auth.currentUser.providerData.some(({ providerId }) => providerId === id);
const hasPassword = () => hasProvider("password");
const shownName = () => document.getElementById("dash-username").innerText;

function requireOnline() {
  if (isOnline()) return true;
  toast("Dafür brauchst du eine Internetverbindung.", "error");
  return false;
}

// Verständliche Meldungen zu den Fehlern von Firebase
const ERRORS = {
  "auth/wrong-password": "Das Passwort stimmt nicht.",
  "auth/invalid-credential": "Das Passwort stimmt nicht.",
  "auth/invalid-login-credentials": "Das Passwort stimmt nicht.",
  "auth/invalid-email": "Das ist keine gültige E-Mail-Adresse.",
  "auth/invalid-new-email": "Das ist keine gültige E-Mail-Adresse.",
  "auth/email-already-in-use": "Diese E-Mail-Adresse wird schon verwendet.",
  "auth/weak-password": "Das neue Passwort ist zu einfach.",
  "auth/too-many-requests": "Zu viele Versuche. Warte ein paar Minuten.",
  "auth/network-request-failed": "Keine Verbindung. Versuche es noch einmal.",
  "auth/popup-closed-by-user": "Die Anmeldung bei Google wurde abgebrochen.",
  "auth/cancelled-popup-request": "Die Anmeldung bei Google wurde abgebrochen.",
  "auth/popup-blocked": "Das Fenster von Google wurde blockiert.",
  "auth/user-mismatch": "Das ist ein anderes Google-Konto.",
};
function errorText(error) {
  console.error("Konto:", error);
  return ERRORS[error.code] || "Das hat nicht geklappt. Versuche es noch einmal.";
}

// Firebase verlangt vor heiklen Änderungen eine frische Anmeldung
const confirmPassword = (password) =>
  reauthenticateWithCredential(
    auth.currentUser,
    EmailAuthProvider.credential(auth.currentUser.email, password),
  );

// --- ANSICHT ---
const row = ({ action, icon, title, detail, value, type = "" }) => {
  const tag = action ? "button" : "div";
  return `
    <${tag} class="set-row ${type}" ${action ? `type="button" data-action="${action}"` : ""}>
      ${icon ? `<i class="set-icon is-${icon}"></i>` : ""}
      <span class="set-text"><b>${title}</b>${detail ? `<span class="st-label">${esc(detail)}</span>` : ""}</span>
      ${value ? `<span class="set-value">${esc(value)}</span>` : ""}
      ${action && action !== "logout" ? '<i class="set-arrow"></i>' : ""}
    </${tag}>`;
};
const list = (...rows) => `<div class="st-card set-list">${rows.join("")}</div>`;

export async function openSettings() {
  const { email } = auth.currentUser;
  settings.innerHTML = `
    <h3>Konto</h3>
    <div class="st-card set-list">
      <button type="button" class="set-row is-person" onclick="showView('view-account')">
        <img alt="" />
        <span class="set-text"><b>${esc(shownName())}</b><span class="st-label">${esc(email)}</span></span>
        <i class="set-arrow"></i>
      </button>
    </div>
    <div id="settings-version"></div>`;
  settings.querySelector("img").src =
    document.getElementById("header-profile-img").src;
  // Nur die installierte Fassung kennt ihre Version, nicht der Live Server
  const version = await appVersion();
  const box = document.getElementById("settings-version");
  if (version && box) {
    box.innerHTML = `<h3>Über</h3>${list(row({ icon: "info", title: "Version", value: version }))}`;
  }
}

export function openAccount() {
  const { email } = auth.currentUser;
  const withPassword = hasPassword();
  account.innerHTML = `
    <h3>Meine Daten</h3>
    ${list(
      row({ action: "name", icon: "name", title: "Name", value: shownName() }),
      row({ action: withPassword && "email", icon: "mail", title: "E-Mail", detail: email }),
    )}
    <h3>Anmeldung</h3>
    ${list(
      withPassword
        ? row({ action: "password", icon: "lock", title: "Passwort", value: "••••••••" })
        : "",
      hasProvider("google.com")
        ? row({
            icon: "google",
            title: "Mit Google angemeldet",
            detail: withPassword ? "" : "Passwort und E-Mail verwaltest du bei Google",
          })
        : "",
    )}
    <div class="set-gap"></div>
    ${list(row({ action: "logout", icon: "logout", title: "Abmelden" }))}
    ${list(row({ action: "remove", icon: "trash", title: "Konto löschen", type: "is-danger" }))}
    <p class="set-note">Beim Löschen verschwinden Profil, Statistiken, Turniere und Freunde für immer.</p>`;
}

// --- NAME, E-MAIL, PASSWORT ---
async function changeName() {
  const done = await askForm({
    title: "Name ändern",
    fields: [
      { name: "name", label: "Dein Name", value: shownName(), max: MAX_NAME, autocomplete: "nickname" },
    ],
    okLabel: "Speichern",
    onSubmit: async ({ name }) => {
      const value = name.trim();
      if (!value) return "Bitte gib einen Namen ein.";
      const user = auth.currentUser;
      try {
        await set(ref(db, `users/${user.uid}/username`), value);
        await updateProfile(user, { displayName: value });
      } catch (error) {
        return errorText(error);
      }
      document.getElementById("stat-active-user").textContent = value;
    },
  });
  if (done) toast("Name gespeichert!");
}

const currentPassword = {
  name: "password",
  label: "Aktuelles Passwort",
  type: "password",
  autocomplete: "current-password",
};

async function changeEmail() {
  let newEmail = "";
  const done = await askForm({
    title: "E-Mail ändern",
    text: "Du bekommst einen Link an die neue Adresse. Erst wenn du ihn antippst, gilt sie. Danach meldest du dich neu an.",
    fields: [
      { name: "email", label: "Neue E-Mail", inputmode: "email", autocomplete: "email" },
      currentPassword,
    ],
    okLabel: "Link senden",
    onSubmit: async ({ email, password }) => {
      newEmail = email.trim();
      if (!/^\S+@\S+\.\S+$/.test(newEmail)) return ERRORS["auth/invalid-email"];
      if (newEmail.toLowerCase() === auth.currentUser.email.toLowerCase()) {
        return "Das ist schon deine E-Mail-Adresse.";
      }
      if (!password) return "Bitte gib dein aktuelles Passwort ein.";
      try {
        await confirmPassword(password);
        auth.languageCode = "de"; // Sprache der E-Mail
        await verifyBeforeUpdateEmail(auth.currentUser, newEmail);
      } catch (error) {
        return errorText(error);
      }
    },
  });
  if (done) toast(`Link gesendet an ${newEmail}. Schau auch im Spam-Ordner nach.`);
}

async function changePassword() {
  const done = await askForm({
    title: "Passwort ändern",
    fields: [
      currentPassword,
      { name: "next", label: "Neues Passwort", type: "password", autocomplete: "new-password" },
    ],
    okLabel: "Speichern",
    onSubmit: async ({ password, next }) => {
      if (!password) return "Bitte gib dein aktuelles Passwort ein.";
      if (next.length < MIN_PASSWORD) {
        return `Das neue Passwort braucht mindestens ${MIN_PASSWORD} Zeichen.`;
      }
      try {
        await confirmPassword(password);
        await updatePassword(auth.currentUser, next);
      } catch (error) {
        return errorText(error);
      }
    },
  });
  if (done) toast("Passwort geändert!");
}

// --- KONTO LÖSCHEN ---
async function removeAccount() {
  const withPassword = hasPassword();
  const done = await askForm({
    title: "Konto endgültig löschen?",
    text: `Profil, Statistiken, Turniere und Freunde werden für immer gelöscht. Das lässt sich nicht rückgängig machen.${withPassword ? "" : " Zur Sicherheit meldest du dich noch einmal bei Google an."}`,
    fields: withPassword ? [currentPassword] : [],
    okLabel: "Löschen",
    isDanger: true,
    onSubmit: async ({ password }) => {
      if (withPassword && !password) return "Bitte gib dein Passwort ein.";
      const user = auth.currentUser;
      try {
        // Zuerst bestätigen: Ohne frische Anmeldung bliebe ein leeres Konto übrig
        if (withPassword) await confirmPassword(password);
        else await reauthenticateWithPopup(user, googleProvider);
        await removeData(user.uid);
        await deleteUser(user);
      } catch (error) {
        return errorText(error);
      }
      clearDevice(user.uid);
    },
  });
  if (done) location.reload();
}

async function removeData(uid) {
  const read = async (path) => (await get(ref(db, path))).val();
  const keys = async (path) => Object.keys((await read(path)) || {});
  const removeAll = (paths) =>
    paths.length &&
    update(ref(db), Object.fromEntries(paths.map((path) => [path, null])));

  const board = await read(`users/${uid}/board`);
  if (board) {
    // Hat das Board die Verbindung schon gelöst, ist nichts mehr zu tun
    await set(ref(db, `boards/${board}/link`), null).catch(() => {});
  }
  const friends = await keys(`friends/${uid}`);
  const requests = await keys(`friend_requests/${uid}`);
  const invites = await keys(`match_invites/${uid}`);
  // Vor den Matches, sonst legt friends.js das Profil für Freunde wieder an
  await removeAll([
    `profiles/${uid}`,
    ...friends.flatMap((id) => [
      `friends/${uid}/${id}`,
      `friends/${id}/${uid}`,
      `friend_requests/${id}/${uid}`,
      `match_invites/${id}/${uid}`,
    ]),
    ...requests.map((id) => `friend_requests/${uid}/${id}`),
    ...invites.map((id) => `match_invites/${uid}/${id}`),
  ]);
  for (const path of ["user_stats", "all_events"]) {
    const ids = Object.keys((await get(ownEntries(path, uid))).val() || {});
    while (ids.length) {
      await removeAll(ids.splice(0, CHUNK).map((id) => `${path}/${id}`));
    }
  }
  await set(ref(db, `users/${uid}`), null);
}

// Laufende Spiele, Warteschlange und letzter Stand auf diesem Gerät
function clearDevice(uid) {
  Object.keys(localStorage)
    .filter((key) => key.startsWith("fc_") && key.endsWith(`_${uid}`))
    .forEach((key) => localStorage.removeItem(key));
}

const ACTIONS = {
  name: changeName,
  email: changeEmail,
  password: changePassword,
  remove: removeAccount,
};

account.addEventListener("click", async (event) => {
  const action = event.target.closest("[data-action]")?.dataset.action;
  if (action === "logout") window.handleLogout();
  else if (action && requireOnline()) {
    await ACTIONS[action]();
    if (auth.currentUser) openAccount();
  }
});
