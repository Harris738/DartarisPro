// Verbindungsstatus: Gibt es gerade eine Verbindung zu Firebase?
import { db, ref, onValue } from "./config.js";

const listeners = [];
let connected = false;
let online = navigator.onLine;
let offlineTimeout = null;

export const isOnline = () => online;
export const isConnected = () => connected;

// Ruft callback bei jeder Änderung auf
export function onConnectionChange(callback) {
  listeners.push(callback);
}

function setOnline(value) {
  online = value;
  document.body.classList.toggle("is-offline", !online);
  listeners.forEach((callback) => callback());
}

function updateStatus() {
  clearTimeout(offlineTimeout);
  if (connected) setOnline(true);
  else if (!navigator.onLine) setOnline(false);
  // Beim Start und nach dem Aufwecken dauert der Verbindungsaufbau kurz
  else offlineTimeout = setTimeout(() => setOnline(false), 5000);
}

onValue(ref(db, ".info/connected"), (snap) => {
  connected = snap.val() === true;
  updateStatus();
});
window.addEventListener("online", updateStatus);
window.addEventListener("offline", () => {
  connected = false;
  updateStatus();
});
