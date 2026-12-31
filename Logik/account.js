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
import { t, LANGUAGE, setLanguage } from "./i18n.js";

const MAX_NAME = 30;
const MIN_PASSWORD = 6;
// Eigener Name und Name in der gewählten Sprache
const LANGUAGES = {
  de: ["Deutsch", t("Deutsch")],
  en: ["English", t("Englisch")],
};
const CHUNK = 200; // so viele Einträge löscht eine Anfrage

const settings = document.getElementById("settings-content");
const account = document.getElementById("account-content");
const languages = document.getElementById("language-content");

const hasProvider = (id) =>
  auth.currentUser.providerData.some(({ providerId }) => providerId === id);
const hasPassword = () => hasProvider("password");
const shownName = () => document.getElementById("dash-username").innerText;

function requireOnline() {
  if (isOnline()) return true;
  toast(t("Dafür brauchst du eine Internetverbindung."), "error");
  return false;
}

// Verständliche Meldungen zu den Fehlern von Firebase
const ERRORS = {
  "auth/wrong-password": t("Das Passwort stimmt nicht."),
  "auth/invalid-credential": t("Das Passwort stimmt nicht."),
  "auth/invalid-login-credentials": t("Das Passwort stimmt nicht."),
  "auth/invalid-email": t("Das ist keine gültige E-Mail-Adresse."),
  "auth/invalid-new-email": t("Das ist keine gültige E-Mail-Adresse."),
  "auth/email-already-in-use": t("Diese E-Mail-Adresse wird schon verwendet."),
  "auth/weak-password": t("Das neue Passwort ist zu einfach."),
  "auth/too-many-requests": t("Zu viele Versuche. Warte ein paar Minuten."),
  "auth/network-request-failed": t("Keine Verbindung. Versuche es noch einmal."),
  "auth/popup-closed-by-user": t("Die Anmeldung bei Google wurde abgebrochen."),
  "auth/cancelled-popup-request": t("Die Anmeldung bei Google wurde abgebrochen."),
  "auth/popup-blocked": t("Das Fenster von Google wurde blockiert."),
  "auth/user-mismatch": t("Das ist ein anderes Google-Konto."),
};
function errorText(error) {
  console.error("Konto:", error);
  return ERRORS[error.code] || t("Das hat nicht geklappt. Versuche es noch einmal.");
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
    <h3>${t("Konto")}</h3>
    <div class="st-card set-list">
      <button type="button" class="set-row is-person" onclick="showView('view-account')">
        <img alt="" />
        <span class="set-text"><b>${esc(shownName())}</b><span class="st-label">${esc(email)}</span></span>
        <i class="set-arrow"></i>
      </button>
    </div>
    <h3>App</h3>
    ${list(row({ action: "language", icon: "globe", title: t("Sprache"), value: LANGUAGES[LANGUAGE][0] }))}
    <div id="settings-version"></div>`;
  settings.querySelector("img").src =
    document.getElementById("header-profile-img").src;
  // Nur die installierte Fassung kennt ihre Version, nicht der Live Server
  const version = await appVersion();
  const box = document.getElementById("settings-version");
  if (version && box) {
    box.innerHTML = `<h3>${t("Über")}</h3>${list(row({ icon: "info", title: "Version", value: version }))}`;
  }
}

export function openAccount() {
  const { email } = auth.currentUser;
  const withPassword = hasPassword();
  account.innerHTML = `
    <h3>${t("Meine Daten")}</h3>
    ${list(
      row({ action: "name", icon: "name", title: "Name", value: shownName() }),
      row({ action: withPassword && "email", icon: "mail", title: t("E-Mail"), detail: email }),
    )}
    <h3>${t("Anmeldung")}</h3>
    ${list(
      withPassword
        ? row({ action: "password", icon: "lock", title: t("Passwort"), value: "••••••••" })
        : "",
      hasProvider("google.com")
        ? row({
            icon: "google",
            title: t("Mit Google angemeldet"),
            detail: withPassword ? "" : t("Passwort und E-Mail verwaltest du bei Google"),
          })
        : "",
    )}
    <div class="set-gap"></div>
    ${list(row({ action: "logout", icon: "logout", title: t("Abmelden") }))}
    ${list(row({ action: "remove", icon: "trash", title: t("Konto löschen"), type: "is-danger" }))}
    <p class="set-note">${t("Beim Löschen verschwinden Profil, Statistiken, Turniere und Freunde für immer.")}</p>`;
}

export function openLanguages() {
  const rows = Object.entries(LANGUAGES).map(
    ([id, [name, translated]]) => `
    <button type="button" class="set-row" role="radio" data-language="${id}" aria-checked="${id === LANGUAGE}">
      <span class="set-text"><b lang="${id}">${name}</b>${translated === name ? "" : `<span class="st-label">${translated}</span>`}</span>
      <i class="set-check"></i>
    </button>`,
  );
  languages.innerHTML = `
    <h3>${t("Sprache der App")}</h3>
    <div class="st-card set-list" role="radiogroup" aria-label="${t("Sprache der App")}">${rows.join("")}</div>
    <p class="set-note">${t("Der Ansager spricht immer Englisch, wie bei großen Turnieren.")}</p>`;
}

// --- NAME, E-MAIL, PASSWORT ---
async function changeName() {
  const done = await askForm({
    title: t("Name ändern"),
    fields: [
      { name: "name", label: t("Dein Name"), value: shownName(), max: MAX_NAME, autocomplete: "nickname" },
    ],
    okLabel: t("Speichern"),
    onSubmit: async ({ name }) => {
      const value = name.trim();
      if (!value) return t("Bitte gib einen Namen ein.");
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
  if (done) toast(t("Name gespeichert!"));
}

const currentPassword = {
  name: "password",
  label: t("Aktuelles Passwort"),
  type: "password",
  autocomplete: "current-password",
};

async function changeEmail() {
  let newEmail = "";
  const done = await askForm({
    title: t("E-Mail ändern"),
    text: t("Du bekommst einen Link an die neue Adresse. Erst wenn du ihn antippst, gilt sie. Danach meldest du dich neu an."),
    fields: [
      { name: "email", label: t("Neue E-Mail"), inputmode: "email", autocomplete: "email" },
      currentPassword,
    ],
    okLabel: t("Link senden"),
    onSubmit: async ({ email, password }) => {
      newEmail = email.trim();
      if (!/^\S+@\S+\.\S+$/.test(newEmail)) return ERRORS["auth/invalid-email"];
      if (newEmail.toLowerCase() === auth.currentUser.email.toLowerCase()) {
        return t("Das ist schon deine E-Mail-Adresse.");
      }
      if (!password) return t("Bitte gib dein aktuelles Passwort ein.");
      try {
        await confirmPassword(password);
        auth.languageCode = LANGUAGE; // Sprache der E-Mail
        await verifyBeforeUpdateEmail(auth.currentUser, newEmail);
      } catch (error) {
        return errorText(error);
      }
    },
  });
  if (done) toast(t("Link gesendet an {0}. Schau auch im Spam-Ordner nach.", newEmail));
}

async function changePassword() {
  const done = await askForm({
    title: t("Passwort ändern"),
    fields: [
      currentPassword,
      { name: "next", label: t("Neues Passwort"), type: "password", autocomplete: "new-password" },
    ],
    okLabel: t("Speichern"),
    onSubmit: async ({ password, next }) => {
      if (!password) return t("Bitte gib dein aktuelles Passwort ein.");
      if (next.length < MIN_PASSWORD) {
        return t("Das neue Passwort braucht mindestens {0} Zeichen.", MIN_PASSWORD);
      }
      try {
        await confirmPassword(password);
        await updatePassword(auth.currentUser, next);
      } catch (error) {
        return errorText(error);
      }
    },
  });
  if (done) toast(t("Passwort geändert!"));
}

// --- KONTO LÖSCHEN ---
async function removeAccount() {
  const withPassword = hasPassword();
  const done = await askForm({
    title: t("Konto endgültig löschen?"),
    text: t("Profil, Statistiken, Turniere und Freunde werden für immer gelöscht. Das lässt sich nicht rückgängig machen.{0}", withPassword ? "" : ` ${t("Zur Sicherheit meldest du dich noch einmal bei Google an.")}`),
    fields: withPassword ? [currentPassword] : [],
    okLabel: t("Löschen"),
    isDanger: true,
    onSubmit: async ({ password }) => {
      if (withPassword && !password) return t("Bitte gib dein Passwort ein.");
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

settings.addEventListener("click", (event) => {
  if (event.target.closest('[data-action="language"]')) {
    window.showView("view-language");
  }
});
languages.addEventListener("click", (event) => {
  const { language } = event.target.closest("[data-language]")?.dataset || {};
  if (language) setLanguage(language);
});

account.addEventListener("click", async (event) => {
  const action = event.target.closest("[data-action]")?.dataset.action;
  if (action === "logout") window.handleLogout();
  else if (action && requireOnline()) {
    await ACTIONS[action]();
    if (auth.currentUser) openAccount();
  }
});
