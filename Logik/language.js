// --- SPRACHE FESTLEGEN ---
// Läuft im <head>, damit schon der Ladebildschirm stimmt. Gilt pro Gerät:
// zuerst die Wahl aus den Einstellungen, sonst die Sprache des Geräts.
(() => {
  const saved = localStorage.getItem("fc_language");
  const isGerman = saved ? saved === "de" : /^de/i.test(navigator.language);
  document.documentElement.lang = isGerman ? "de" : "en";
})();
