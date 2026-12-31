// Meldet den Service Worker (sw.js) an und weist auf neue Versionen hin
const isLocal = ["localhost", "127.0.0.1"].includes(location.hostname);

// Lokal nicht, sonst zeigt Live Server beim Entwickeln alte Dateien
if ("serviceWorker" in navigator && !isLocal) {
  window.addEventListener("load", () => {
    start().catch((error) => console.warn("Offline-Modus nicht bereit:", error));
  });
}

async function start() {
  const sw = navigator.serviceWorker;
  const registration = await sw.register("sw.js");

  // Der Hinweis ist während eines Matches per CSS ausgeblendet
  const checkForUpdate = () => {
    if (registration.waiting && sw.controller) {
      document.body.classList.add("update-ready");
    }
  };
  const watch = () =>
    registration.installing?.addEventListener("statechange", checkForUpdate);
  registration.addEventListener("updatefound", watch);
  watch();
  checkForUpdate();

  document.getElementById("update-btn").onclick = () => {
    if (!registration.waiting) return location.reload();
    sw.addEventListener("controllerchange", () => location.reload(), {
      once: true,
    });
    registration.waiting.postMessage("skip-waiting");
  };

  // Installierte Apps bleiben lange offen: beim Zurückkehren nachsehen
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) registration.update().catch(() => {});
  });

  (await sw.ready).active.postMessage("cache-sounds");
}

// Version der laufenden App, null ohne Service Worker (Live Server)
export function appVersion() {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return Promise.resolve(null);
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (event) => resolve(event.data);
    worker.postMessage("version", [port2]);
  });
}
