// --- ÜBERSETZEN ---
// Der deutsche Text ist zugleich der Schlüssel, die englischen Texte stehen in
// en.js. Fehlt dort einer, erscheint er auf Deutsch. Alles, was in der Datenbank
// steht oder verglichen wird, bleibt immer deutsch.
import en from "./en.js";

export const LANGUAGE = document.documentElement.lang;
const isEnglish = LANGUAGE === "en";
const LOCALE = isEnglish ? "en-GB" : "de-DE";

// Werte stehen als {0}, {1} im Text. Braucht ein Wort im Englischen mehrere
// Übersetzungen, folgt nach | ein Zusatz, den niemand sieht: "Doppel|Feld".
export function t(text, ...values) {
  const found = (isEnglish && en[text]) || text.split("|")[0];
  return values.length
    ? found.replace(/\{(\d)\}/g, (_, index) => values[index])
    : found;
}

// Zahlen und Datum: 48,52 und 31.12.26 oder 48.52 und 31/12/26
export const decimal = (value, digits) =>
  isEnglish ? value.toFixed(digits) : value.toFixed(digits).replace(".", ",");
// Für Werte aus einer Tabelle, die ihre Stellen behalten: 2.4 wird zu 2,4
export const decimalText = (value) =>
  isEnglish ? String(value) : String(value).replace(".", ",");
export const whole = (value) => value.toLocaleString(LOCALE);
export const shortDate = (time) =>
  new Date(time).toLocaleDateString(LOCALE, {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  });

// Neu laden, denn viele Texte entstehen schon beim Start. Laufende Spiele sind
// gesichert, danach geht es in den Einstellungen weiter.
export function setLanguage(language) {
  if (language === LANGUAGE) return;
  localStorage.setItem("fc_language", language);
  sessionStorage.setItem("fc_open", "view-settings");
  location.reload();
}

// Feste Texte der index.html. Dieses Modul läuft vor allen anderen, die Seite
// enthält hier also noch keine Namen oder Daten.
if (isEnglish) {
  const translate = (text) => {
    const key = text.trim().replace(/\s+/g, " ");
    return key && en[key] ? text.replace(text.trim(), () => en[key]) : text;
  };
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const node = texts.currentNode;
    const text = translate(node.data);
    if (text !== node.data) node.data = text;
  }
  for (const name of ["placeholder", "aria-label", "title", "alt"]) {
    document.querySelectorAll(`[${name}]`).forEach((element) => {
      element.setAttribute(name, translate(element.getAttribute(name)));
    });
  }
}
