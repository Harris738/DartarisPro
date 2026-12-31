import { auth, db, googleProvider } from "./config.js"; // googleProvider importiert
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signOut,
  updateProfile,
  sendPasswordResetEmail,
  updateEmail,
  updatePassword,
  signInWithPopup,
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import {
  ref,
  get,
  set,
  onValue,
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";
import { DEFAULT_AVATAR, toast, askConfirm } from "./ui.js";
import { readCache, clearCache, cachedPhoto } from "./cache.js";

// EXPORT: Damit counter.js und andere Dateien wissen, wer eingeloggt ist
export let currentUser = null;
export let authReady = false; // true, sobald Firebase den Login-Status kennt

window.toggleAuthMode = (isRegistering) => {
  document.getElementById("username-wrapper").style.display = isRegistering
    ? "block"
    : "none";
  document.getElementById("login-actions").style.display = isRegistering
    ? "none"
    : "block";
  document.getElementById("register-actions").style.display = isRegistering
    ? "block"
    : "none";
  document.getElementById("auth-title").innerText = isRegistering
    ? "Neuen Account erstellen"
    : "Bei Dartaris anmelden";
  document.getElementById("auth-error").innerText = "";
  const forgotPw = document.getElementById("forgot-pw-wrapper");
  if (forgotPw) {
    forgotPw.style.display = isRegistering ? "none" : "flex";
  }
};

window.handleAuth = (mode) => {
  const email = document.getElementById("auth-email").value;
  const pass = document.getElementById("auth-pass").value;
  const username = document.getElementById("auth-username").value;
  const errEl = document.getElementById("auth-error");

  if (mode === "register") {
    if (!username) return toast("Benutzername erforderlich!", "error");
    createUserWithEmailAndPassword(auth, email, pass)
      .then((cred) =>
        updateProfile(cred.user, { displayName: username }).then(() =>
          location.reload(),
        ),
      )
      .catch((e) => (errEl.innerText = e.message));
  } else {
    signInWithEmailAndPassword(auth, email, pass).catch(
      (e) => (errEl.innerText = "Login fehlgeschlagen."),
    );
  }
};

window.handleGoogleLogin = () => {
  signInWithPopup(auth, googleProvider)
    .then((result) => {
      const user = result.user;
      get(ref(db, `users/${user.uid}/photo`)).then((snap) => {
        if (!snap.exists() && user.photoURL) {
          set(ref(db, `users/${user.uid}/photo`), user.photoURL);
        }
      });
    })
    .catch((error) => {
      console.error("Google Error:", error.code, error.message);
      document.getElementById("auth-error").innerText =
        "Login fehlgeschlagen oder abgebrochen.";
    });
};

window.forgotPassword = () => {
  const email = document.getElementById("auth-email").value;
  if (!email) return toast("Bitte E-Mail Adresse eingeben.", "error");
  sendPasswordResetEmail(auth, email)
    .then(() =>
      toast("Reset-Link wurde an deine E-Mail gesendet! (Spam-Ordner prüfen)"),
    )
    .catch((e) => toast("Fehler: " + e.message, "error"));
};

window.handleLogout = async () => {
  if (await askConfirm("Möchtest du dich wirklich abmelden?", "Abmelden")) {
    if (currentUser) clearCache(currentUser.uid);
    signOut(auth)
      .then(() => {
        location.reload();
      })
      .catch((error) => {
        console.error("Fehler beim Abmelden:", error);
      });
  }
};

onAuthStateChanged(auth, (user) => {
  authReady = true;

  if (user) {
    currentUser = user;

    // EventManager Namensanzeige
    const eventUserDisplay = document.getElementById("stat-active-user");
    if (eventUserDisplay) {
      // Nutze den Displaynamen aus Firebase oder den User-Teil der E-Mail als Fallback
      eventUserDisplay.textContent =
        user.displayName || user.email.split("@")[0].toUpperCase();
    }

    //  Name aus Profil oder DB laden
    showName(
      readCache(user.uid, "profile")?.username || user.displayName || "User",
    );

    // Echtzeit-Update für den Namen aus der DB (falls geändert)
    onValue(ref(db, `users/${user.uid}/username`), (snap) => {
      if (snap.exists()) showName(snap.val());
    });

    //  Foto laden (Header & Dashboard), ohne Internet das zuletzt bekannte
    showPhoto(cachedPhoto(user.uid) || user.photoURL || DEFAULT_AVATAR);
    get(ref(db, `users/${user.uid}/photo`))
      .then((snap) => {
        if (snap.exists()) showPhoto(snap.val());
      })
      .catch((error) => console.warn("Profilbild nicht geladen:", error));

    if (window.showView) window.showView("view-dashboard");
    if (window.initDashboard) window.initDashboard();
  } else {
    currentUser = null;
    if (window.showView) window.showView("view-login");
  }

  // Ist app.js noch nicht geladen, stünde hier noch die Login-Seite.
  // Dann bis zum Ende des Ladens warten, damit sie nicht kurz aufblitzt.
  if (window.showView) hideLoader();
  else window.addEventListener("load", hideLoader, { once: true });
});

// Name auf dem Dashboard, lange Namen kleiner
function showName(name) {
  const el = document.getElementById("dash-username");
  el.innerText = name;
  el.classList.toggle("is-long", el.innerText.length > 10);
}

function showPhoto(src) {
  ["profile-img-preview", "header-profile-img", "dash-img"].forEach((id) => {
    const img = document.getElementById(id);
    if (!img) return;
    img.onerror = () => {
      img.onerror = null;
      img.src = DEFAULT_AVATAR;
    };
    img.src = src;
  });
}

function hideLoader() {
  const loader = document.getElementById("app-loader");
  if (!loader) return;
  loader.classList.add("loader-hidden");
  setTimeout(() => {
    loader.style.display = "none";
  }, 200); // Dauer der Ausblendung, siehe index.html
}

// Profilbild: scharf genug für die Dartscheibe auf dem Dashboard. Es liegt auch
// bei Freunden auf dem Gerät, deshalb begrenzt (Firebase erlaubt 100.000 Zeichen).
const PHOTO_SIZE = 400;
const PHOTO_MAX_LENGTH = 60000;

function compressPhoto(canvas) {
  let quality = 0.85;
  let photo = canvas.toDataURL("image/jpeg", quality);
  while (photo.length > PHOTO_MAX_LENGTH && quality > 0.2) {
    quality -= 0.1;
    photo = canvas.toDataURL("image/jpeg", quality);
  }
  return photo;
}

// Profil-Funktionen
window.handleImageUpload = (input) => {
  const file = input.files[0];
  if (!file) return;
  const statusEl = document.getElementById("upload-status");
  statusEl.innerText = "Verarbeite Bild...";
  statusEl.style.color = "var(--gold)";
  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const size = PHOTO_SIZE;
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      const scale = Math.max(size / img.width, size / img.height);
      const x = (size - img.width * scale) / 2;
      const y = (size - img.height * scale) / 2;
      ctx.drawImage(img, x, y, img.width * scale, img.height * scale);
      const compressedBase64 = compressPhoto(canvas);
      set(ref(db, `users/${auth.currentUser.uid}/photo`), compressedBase64)
        .then(() => {
          showPhoto(compressedBase64);
          statusEl.innerText = "Profilbild gespeichert!";
          statusEl.style.color = "var(--qualify-green)";
        })
        .catch((err) => {
          statusEl.innerText = "Fehler beim Speichern!";
          console.error(err);
        });
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
};

window.updateUserEmail = () => {
  const newEmail = document.getElementById("profile-email").value;
  const msg = document.getElementById("profile-msg");
  updateEmail(auth.currentUser, newEmail)
    .then(() => {
      msg.innerText = "E-Mail erfolgreich geändert!";
      msg.style.color = "var(--qualify-green)";
    })
    .catch((e) => {
      msg.innerText = "Fehler: Erfordert evtl. neuen Login.";
      msg.style.color = "var(--danger)";
    });
};

window.updateUserPassword = () => {
  const newPass = document.getElementById("profile-pass").value;
  const msg = document.getElementById("profile-msg");
  if (newPass.length < 6) return toast("Passwort zu kurz! Mindestens 6 Zeichen.", "error");
  updatePassword(auth.currentUser, newPass)
    .then(() => {
      msg.innerText = "Passwort erfolgreich geändert!";
      msg.style.color = "var(--qualify-green)";
    })
    .catch((e) => {
      msg.innerText = "Fehler: Erfordert evtl. neuen Login.";
      msg.style.color = "var(--danger)";
    });
};
