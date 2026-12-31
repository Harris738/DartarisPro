// --- FESTE BILDSCHIRMHÖHE AUF DEM IPHONE ---
// Installierten Apps meldet iOS je nach Länge der Seite mal die ganze Höhe, mal
// eine ohne die Leiste der Uhrzeit. Richtet sich die Seite danach, schaukelt
// sich beides auf und das Bild flackert mit 60 Wechseln pro Sekunde. Deshalb
// gilt hier die Höhe des Geräts, siehe .is-ios-app in base.css.
// Läuft im <head>, damit schon das erste Bild stimmt.
(() => {
  if (!navigator.standalone) return;
  const root = document.documentElement;
  const portrait = window.matchMedia("(orientation: portrait)");
  const isPhone = /iPhone|iPod/.test(navigator.userAgent);

  const update = () => {
    const long = Math.max(screen.width, screen.height);
    const short = Math.min(screen.width, screen.height);
    // Auf dem iPad kann die App in einem kleineren Fenster laufen
    const isFull =
      isPhone || window.innerWidth === (portrait.matches ? short : long);
    root.classList.toggle("is-ios-app", isFull);
    root.style.setProperty(
      "--app-height",
      `${portrait.matches ? long : short}px`,
    );
  };
  update();
  portrait.addEventListener("change", update);
  if (!isPhone) window.addEventListener("resize", update);
})();
