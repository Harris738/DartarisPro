// --- TRAININGSSPIEL 121: OBERFLÄCHE ---
// Einstellungen, Spielerkarte und Ergebnis. Der Ablauf liegt in counter.js.
import { esc } from "./ui.js";
import {
  DARTS_PER_CHECK,
  ROUNDS,
  SAFEHOUSE_RULES,
  attemptStats,
  winner121,
} from "./game121.js";

const settings = { dartsPerCheck: 9, safehouseRule: "three", rounds: 10 };
let menuOpen = false;

export const settings121 = () => ({ ...settings });

const panel = document.getElementById("setup-121");

export const safehouseLabel = (id) =>
  SAFEHOUSE_RULES.find((rule) => rule.id === id).label;
export const roundsLabel = (rounds) =>
  rounds ? `${rounds} Runden` : "Unendlich";

function toggleRow(name, values, label = String) {
  const buttons = values
    .map(
      (value) =>
        `<button type="button" class="fc-pill-btn ${settings[name] === value ? "active" : ""}" data-name="${name}" data-value="${value}" aria-pressed="${settings[name] === value}">${label(value)}</button>`,
    )
    .join("");
  return `<div class="fc-toggle-row" style="grid-template-columns: repeat(${values.length}, 1fr)">${buttons}</div>`;
}

function renderSetup() {
  panel.innerHTML = `
    <div class="fc-setting-label">Darts pro Check</div>
    ${toggleRow("dartsPerCheck", DARTS_PER_CHECK)}
    <div class="fc-setting-label">Safehouse-Regel</div>
    <div class="safe-menu">
      <button type="button" class="safe-current" data-menu aria-expanded="${menuOpen}">
        ${safehouseLabel(settings.safehouseRule)}
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7" /></svg>
      </button>
      ${
        menuOpen
          ? SAFEHOUSE_RULES.map(
              ({ id, label, text }) => `
      <button type="button" class="safe-option" data-name="safehouseRule" data-value="${id}" aria-pressed="${id === settings.safehouseRule}">
        <b>${label}</b><span>${text}</span>
      </button>`,
            ).join("")
          : ""
      }
    </div>
    <div class="fc-setting-label">Runden</div>
    ${toggleRow("rounds", ROUNDS, (n) => n || "Unendlich")}`;
}

panel.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const { name, value } = button.dataset;
  if (name) {
    settings[name] = name === "safehouseRule" ? value : Number(value);
    menuOpen = false;
  } else {
    menuOpen = !menuOpen;
  }
  renderSetup();
});
renderSetup();

// --- SPIELERKARTE ---
export function roundText(game, player) {
  const { rounds } = game.config;
  const current = player.attempts.length + 1;
  return rounds
    ? `Runde ${Math.min(current, rounds)}/${rounds}`
    : `Runde ${current}`;
}

export const cardFooter = (player) => `
  <div class="safe-line">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" /></svg>
    Safehouse ${player.safehouse}
  </div>
  ${player.done ? "170 gecheckt!" : `Finish ${player.target} · ${player.visits.length ? "noch " : ""}${player.dartsLeft} Darts`}`;

// --- ERGEBNIS ---
const percent = (part, total) =>
  total ? `${Math.round((part / total) * 100)} %` : "-";

export function summary121(game) {
  const { rounds, dartsPerCheck } = game.config;
  const winner = winner121(game);
  const solo = game.players.length === 1;
  return {
    label: solo || winner ? "Spiel beendet" : "Spiel beendet, kein Sieger",
    title: solo ? game.players[0].name : winner ? winner.name : "Unentschieden",
    meta: `121 • ${roundsLabel(rounds)} • ${dartsPerCheck} Darts pro Check`,
    cards: game.players
      .map((player) => {
        const stats = attemptStats(player.attempts);
        const values = [
          ["Checks", `${stats.checks} von ${stats.attempts}`],
          ["Checkquote", percent(stats.checks, stats.attempts)],
          [
            "Ø Darts pro Check",
            stats.dartsPerCheck?.toFixed(1).replace(".", ",") ?? "-",
          ],
          ["Mit 3 Darts", stats.quickChecks],
        ];
        return `
          <div class="summary-player-card ${player === winner ? "is-winner" : ""}">
            <div class="summary-player-header">
              <span class="summary-player-name">${esc(player.name)}</span>
              <span class="summary-player-legs">${stats.highCheck ? `Höchstes Finish ${stats.highCheck}` : "Kein Check"}</span>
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
