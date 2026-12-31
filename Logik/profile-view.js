// --- MEIN PROFIL ---
// Zeigt die wichtigsten Werte des Spielers. Berechnet werden sie in stats.js.
import { profileStats } from "./stats.js";

const page = document.getElementById("profile-content");

// Dieselbe Dartscheibe wie auf dem Dashboard. Der Farbverlauf braucht eine
// eigene ID, denn aus einer ausgeblendeten Seite lässt er sich nicht verwenden.
const ring = document
  .querySelector("#view-dashboard .hero-board svg")
  .cloneNode(true);
ring.querySelector("linearGradient").id = "profile-gold";
document.querySelector("#view-profile .hero-board").prepend(ring);

const whole = (value) => value.toLocaleString("de-DE");

// Bis 10.000 die ganze Zahl, darüber kurz: 21.480 wird zu 21K
const MAX_FULL = 10000;
export const shortNumber = (value) =>
  value > MAX_FULL ? `${whole(Math.floor(value / 1000))}K` : whole(value);

const tile = (label, value, gold = "") => `
  <div class="st-card pf-tile">
    <strong class="${gold}">${value}</strong>
    <span class="st-label">${label}</span>
  </div>`;

const row = (label, value) =>
  `<div class="set-row"><b>${label}</b><span class="set-value">${value}</span></div>`;

function balance({ loaded, matches, wins }) {
  if (!loaded) return "";
  if (!matches) return "Noch kein Match";
  return `${whole(matches)} ${matches === 1 ? "Match" : "Matches"}, ${whole(wins)} gewonnen`;
}

export function renderProfile({ matches, profile, loaded }) {
  const stats = profileStats(matches, profile);
  document.getElementById("profile-balance").innerText = balance({
    loaded,
    ...stats,
  });
  const most = Math.max(...stats.high.map(({ count }) => count), 1);
  page.innerHTML = `
    <div class="pf-tiles">
      ${tile("Average", stats.average === null ? "–" : stats.average.toFixed(2).replace(".", ","), "gold-part")}
      ${tile("Darts", loaded ? shortNumber(stats.darts) : "–")}
      ${tile("180er", loaded ? whole(stats.high[0].count) : "–")}
    </div>
    <h3>Hohe Aufnahmen</h3>
    <div class="st-card pf-bars">
      ${stats.high
        .map(
          ({ label, count }) => `
        <span>${label}</span>
        <div class="st-bar"><i style="width:${((count / most) * 100).toFixed(1)}%"></i></div>
        <b>${loaded ? whole(count) : "–"}</b>`,
        )
        .join("")}
    </div>
    <h3>Bestleistungen</h3>
    <div class="st-card set-list">
      ${row("Höchstes Finish", stats.highFinish ?? "–")}
      ${stats.bestLegs
        .map(({ start, darts }) =>
          row(`Bestes Leg ${start}`, darts ? `${darts} Darts` : "–"),
        )
        .join("")}
    </div>
    <div class="st-card set-list">
      <button type="button" class="set-row" onclick="showView('view-stats')">
        <i class="set-icon is-stats"></i><b>Alle Statistiken ansehen</b><i class="set-arrow"></i>
      </button>
    </div>`;
}
