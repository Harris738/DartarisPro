// --- TRAININGSSPIEL BOB'S 27: OBERFLÄCHE ---
// Einstellungen, Spielerkarte, Eingabe und Ergebnis. Der Ablauf liegt in counter.js.
import { esc } from "./ui.js";
import {
  MODES_27,
  ROUNDS_27,
  doubleLabel,
  doubleValue,
  nextField,
  playerStats27,
  winner27,
} from "./bob27.js";
import { t } from "./i18n.js";

const settings = { hard: true };
export const settings27 = () => ({ ...settings });

const panel = document.getElementById("setup-27");

const modeOf = (hard) => MODES_27.find((mode) => mode.hard === hard);
export const modeLabel27 = (hard) => modeOf(hard).label;

// Echtes Minuszeichen, es ist so breit wie das Plus
export const signed = (points) => String(points).replace("-", "−");

function renderSetup() {
  panel.innerHTML = `
    <div class="fc-setting-label">${t("Modus")}</div>
    <div class="fc-toggle-row" style="grid-template-columns: 1fr 1fr">
      ${MODES_27.map(
        ({ hard, label }) =>
          `<button type="button" class="fc-pill-btn ${hard === settings.hard ? "active" : ""}" data-hard="${hard}" aria-pressed="${hard === settings.hard}">${label}</button>`,
      ).join("")}
    </div>
    <p class="b27-note">${modeOf(settings.hard).text}</p>`;
}

panel.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  settings.hard = button.dataset.hard === "true";
  renderSetup();
});
renderSetup();

// --- SPIELERKARTE ---
export function roundText27({ rounds, out }) {
  const current = rounds.length + (out ? 0 : 1);
  return t("Runde {0}/{1}", Math.min(current, ROUNDS_27), ROUNDS_27);
}

const percent = (part, total) =>
  total ? t("{0} %", Math.round((part / total) * 100)) : "–";

export function cardFooter27(player) {
  const { hits, darts, lastField } = playerStats27(player);
  return player.out
    ? t("Aus bei {0}", doubleLabel(lastField))
    : t("Trefferquote {0}", percent(hits, darts));
}

// --- EINGABE ---
export function inputPanel27(game) {
  const field = nextField(game.players[game.activePlayerIndex]);
  const value = doubleValue(field);
  const buttons = [0, 1, 2, 3]
    .map(
      (hits) =>
        `<button type="button" data-hits="${hits}" class="${hits ? "gold" : ""}">${hits}<small>${hits ? `+${hits * value}` : `−${value}`}</small></button>`,
    )
    .join("");
  return `
    <div class="st-card b27-target">
      <div class="st-label">${t("Drei Darts auf")}<br>${t("Treffer|einer")} <b>+${value}</b> ${t("· keiner")} <b>−${value}</b></div>
      <div class="tr-target">${doubleLabel(field)}</div>
    </div>
    <div class="st-label tr-question">${t("Wie viele getroffen?")}</div>
    <div class="tr-buttons four">${buttons}</div>
    <button type="button" class="tr-undo" data-undo ${game.log.length ? "" : "disabled"}>${t("↩ Rückgängig")}</button>`;
}

// --- ERGEBNIS ---
export function summary27(game) {
  const winner = winner27(game);
  const solo = game.players.length === 1;
  return {
    label: solo || winner ? t("Spiel beendet") : t("Spiel beendet, kein Sieger"),
    title: solo ? game.players[0].name : winner ? winner.name : t("Unentschieden"),
    meta: `Bob's 27 • ${modeLabel27(game.config.hard)}`,
    cards: game.players
      .map((player) => {
        const stats = playerStats27(player);
        const values = [
          [t("Trefferquote"), percent(stats.hits, stats.darts)],
          [t("Treffer"), t("{0} von {1}", stats.hits, stats.darts)],
          [t("Bestes Doppel"), stats.bestField ? doubleLabel(stats.bestField) : "–"],
          [t("Gekommen bis"), doubleLabel(stats.lastField)],
        ];
        return `
          <div class="summary-player-card ${player === winner ? "is-winner" : ""}">
            <div class="summary-player-header">
              <span class="summary-player-name">${esc(player.name)}</span>
              <span class="summary-player-legs">${stats.out ? t("Ausgeschieden") : t("{0} Punkte", signed(stats.score))}</span>
            </div>
            <div class="summary-stats-grid">
              ${values
                .map(
                  ([label, value]) => `
              <div class="summary-stat-item">
                <span class="summary-stat-label">${label}</span>
                <span class="summary-stat-value">${value}</span>
              </div>`,
                )
                .join("")}
            </div>
          </div>`;
      })
      .join(""),
  };
}
