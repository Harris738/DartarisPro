import { dartsVisit } from "./game.js";
import { toast } from "./ui.js";

// --- EINGABE IM COUNTER: PUNKTE ODER EINZELNE DARTS ---
// Hier liegt nur die Eingabe. Aus drei Darts wird eine Aufnahme mit ihrer
// Gesamtpunktzahl, der Ablauf danach ist derselbe wie beim Ziffernblock.

const arena = document.getElementById("counter-arena");
const pad = document.getElementById("dart-pad");
const slots = document.getElementById("dart-slots");
const menu = document.getElementById("input-menu");
const menuButton = document.getElementById("input-menu-btn");
const segment = pad.querySelector(".dart-seg");

let usesDarts = false; // Standard ist immer der Ziffernblock
let darts = []; // { points, isDouble, label }
let multiplier = 1;
let getPlayer = () => null; // { score, outMode } oder null, wenn gesperrt
let onChange = () => {};

export const isDartInput = () => usesDarts;

function render() {
  arena.classList.toggle("is-darts", usesDarts);
  menu.querySelectorAll("button").forEach((button) => {
    const isActive = (button.dataset.input === "darts") === usesDarts;
    button.setAttribute("aria-pressed", isActive);
  });
  segment.querySelectorAll("button").forEach((button) => {
    const isActive = Number(button.dataset.multiplier) === multiplier;
    button.setAttribute("aria-pressed", isActive);
  });
  slots.querySelectorAll("i").forEach((slot, i) => {
    slot.innerText = darts[i]?.label ?? "–";
    slot.classList.toggle("is-empty", !darts[i]);
  });
  slots.querySelector("b").innerText = darts.reduce((sum, d) => sum + d.points, 0);
  const player = getPlayer();
  const isClosed = player && dartsVisit(player, darts).state !== "open";
  pad.classList.toggle("is-full", !!isClosed);
}

export function clearDarts() {
  darts = [];
  multiplier = 1;
  render();
}

// Sperrt die Tasten, solange der DartBot wirft
export function setDartPadLocked(isLocked) {
  pad.classList.toggle("is-waiting", isLocked);
}

export function setDartInput(value) {
  usesDarts = value;
  closeMenu();
  clearDarts();
}

export function initDartInput(options) {
  ({ getPlayer, onChange } = options);
  render();
}

function createDart({ field, marks }) {
  const number = Number(field);
  const times = Number(marks) || multiplier;
  const points = number * times;
  let label = "0";
  if (number === 25) label = times === 2 ? "Bull" : "SB";
  else if (number) label = `${["", "", "D", "T"][times]}${number}`;
  return { points, isDouble: times === 2 && number > 0, label };
}

function addDart(data) {
  const player = getPlayer();
  // Nach drei Darts, einem Check oder Überwerfen ist die Aufnahme zu Ende
  if (!player || dartsVisit(player, darts).state !== "open") return;
  darts.push(createDart(data));
  multiplier = 1;
  render();
}

export function removeDart() {
  darts.pop();
  multiplier = 1;
  render();
}

// Die eingegebene Aufnahme, oder null, solange noch Darts fehlen
export function readDarts() {
  const player = getPlayer();
  if (!player) return null;
  const result = dartsVisit(player, darts);
  if (result.state === "open") {
    const open = 3 - darts.length;
    toast(
      `Noch ${open === 1 ? "1 Dart" : `${open} Darts`} offen. Bei einem Fehlwurf auf „Daneben“ tippen.`,
    );
    return null;
  }
  return result;
}

pad.addEventListener("click", (event) => {
  const { dataset } = event.target.closest("button") ?? {};
  if (!dataset) return;
  if (dataset.multiplier) {
    multiplier = Number(dataset.multiplier);
    render();
  } else if ("remove" in dataset) removeDart();
  else if (dataset.field) addDart(dataset);
});

// --- AUSWAHLMENÜ ---
function toggleMenu(isOpen) {
  menu.hidden = !isOpen;
  menuButton.setAttribute("aria-expanded", isOpen);
}
const closeMenu = () => toggleMenu(false);

menuButton.addEventListener("click", () => toggleMenu(menu.hidden));
menu.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const value = button.dataset.input === "darts";
  if (value === usesDarts) return closeMenu();
  setDartInput(value);
  onChange();
});
// Tippen daneben schließt das Menü. Spieltasten melden sich schon beim Berühren.
document.addEventListener("click", (event) => {
  if (!menu.hidden && !event.target.closest("#input-menu, #input-menu-btn")) {
    closeMenu();
  }
});
