import { unlockAudioContext } from "./caller.js";

// --- TIPPEN AUF HANDY UND TABLET ---
// Der Browser meldet einen Klick erst beim Loslassen. Überlappen sich zwei
// Finger oder rutscht einer, meldet er gar keinen. Deshalb:
// - Spieltasten reagieren beim Berühren, jeder Finger zählt einzeln.
// - OK und Rückgängig im Counter reagieren beim Loslassen, damit kein
//   versehentlicher Tipper zählt, leuchten aber schon beim Berühren.
// - Alle anderen Knöpfe reagieren beim Loslassen und verzeihen leichtes Rutschen.
// Maus und Tastatur laufen unverändert über den normalen Klick.

const GAME_KEYS = [
  ".numpad-grid button",
  "#dart-pad button",
  "#input-27 [data-hits]",
  "#cricket-content [data-field]",
  "#cricket-content [data-multiplier]",
  "#cricket-content [data-miss]",
  "#cricket-content [data-undo]",
  "#training-content [data-input]",
  "#training-content [data-undo]",
].join(",");
const RELEASE_KEYS = ".send-btn-green, .undo-btn, #input-27 [data-undo]";
const BUTTONS =
  "button, summary, [onclick], #btn-dashboard-tournaments, .is-board #dart-slots i, #board-darts i";
// Diese Felder bedient der Browser selbst
const NATIVE = "input, select, textarea, label, a";

const MAX_SLIP = 24; // so weit darf der Finger beim Tippen rutschen
const FLASH_MS = 130; // so lange leuchtet eine Taste mindestens
const OK_PAUSE_MS = 300; // ein doppelter Tipper auf OK soll keine 0 eintragen

const taps = new Map(); // Finger -> begonnener Tipper auf einen Knopf
let lastOk = -OK_PAUSE_MS;

const pageScrolls = () =>
  document.documentElement.scrollHeight > window.innerHeight + 1;

function flash(button) {
  button.classList.add("is-pressed");
  setTimeout(() => button.classList.remove("is-pressed"), FLASH_MS);
}

function click(target, { clientX, clientY }) {
  target.dispatchEvent(
    new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX,
      clientY,
    }),
  );
}

// Das iPhone gibt den Ton erst beim Loslassen frei. Der Finger meldet sich beim
// ursprünglichen Ziel, auch wenn die Taste inzwischen neu gezeichnet wurde.
function unlockOnRelease(target) {
  target.addEventListener("touchend", () => unlockAudioContext(), {
    once: true,
    passive: true,
  });
}

function pressGameKey(event, touch, key) {
  event.preventDefault(); // sonst folgt beim Loslassen ein zweiter Klick
  unlockOnRelease(touch.target);
  flash(key);
  unlockAudioContext(); // vor der Ansage, die der Tipper auslöst
  click(touch.target, touch);
  // Cricket und Training zeichnen ihre Tasten neu, die neue leuchtet weiter
  if (!key.isConnected) {
    const fresh = document
      .elementFromPoint(touch.clientX, touch.clientY)
      ?.closest(GAME_KEYS);
    if (fresh) flash(fresh);
  }
}

function onTouchEnd(event) {
  for (const touch of event.changedTouches) {
    const tap = taps.get(touch.identifier);
    taps.delete(touch.identifier);
    if (!tap) continue;
    tap.button.classList.remove("is-pressed");
    const slip = Math.hypot(touch.clientX - tap.x, touch.clientY - tap.y);
    if (slip > MAX_SLIP || !tap.button.isConnected) continue;
    if (tap.button.matches(":disabled")) continue;
    if (tap.button.matches(".send-btn-green")) {
      if (event.timeStamp - lastOk < OK_PAUSE_MS) {
        if (event.cancelable) event.preventDefault();
        continue;
      }
      lastOk = event.timeStamp;
    }
    flash(tap.button);
    // Ein ruhiger, einzelner Finger: Den Klick meldet der Browser zuverlässig
    if (!tap.moved && !tap.shared) continue;
    if (!event.cancelable) continue;
    event.preventDefault();
    // Wie beim normalen Tippen: Ein offenes Eingabefeld wird verlassen
    if (document.activeElement?.matches(NATIVE)) document.activeElement.blur();
    click(touch.target, touch);
  }
}

document.addEventListener(
  "touchstart",
  (event) => {
    const isShared = event.touches.length > 1;
    if (isShared) taps.forEach((tap) => (tap.shared = true));

    for (const touch of event.changedTouches) {
      const { target } = touch;
      const key = target.closest?.(GAME_KEYS);
      // Lässt sich die Seite scrollen (kleines Handy), zählt erst das Loslassen
      if (key && event.cancelable && !pageScrolls()) {
        if (!key.matches(":disabled")) pressGameKey(event, touch, key);
        continue;
      }
      const button = target.closest?.(BUTTONS);
      if (!button || target.closest(NATIVE)) continue;
      if (button.matches(RELEASE_KEYS) && !button.matches(":disabled")) {
        button.classList.add("is-pressed");
      }
      taps.set(touch.identifier, {
        button,
        x: touch.clientX,
        y: touch.clientY,
        moved: false,
        shared: isShared,
      });
    }
  },
  { passive: false },
);

document.addEventListener(
  "touchmove",
  (event) => {
    for (const touch of event.changedTouches) {
      const tap = taps.get(touch.identifier);
      if (tap) tap.moved = true;
    }
  },
  { passive: true },
);

document.addEventListener("touchend", onTouchEnd, { passive: false });
document.addEventListener("touchcancel", (event) => {
  for (const touch of event.changedTouches) {
    taps.get(touch.identifier)?.button.classList.remove("is-pressed");
    taps.delete(touch.identifier);
  }
});
// Wer scrollt, tippt nicht
document.addEventListener(
  "scroll",
  () => {
    taps.forEach(({ button }) => button.classList.remove("is-pressed"));
    taps.clear();
  },
  { capture: true, passive: true },
);
