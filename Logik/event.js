import { db, auth, ref, push, get, update, remove, set } from "./config.js";
import { currentUser } from "./auth.js";
import { esc, toast, askConfirm } from "./ui.js";
import { isOnline } from "./online.js";
import { pendingEntries } from "./outbox.js";
import { recordKey, getWinner, isPlayable } from "./tournament.js";
import { t } from "./i18n.js";

// In der Datenbank stehen diese Wörter immer deutsch
const roundName = (name) => {
  const [, word, number] = name.match(/^(Spieltag|Runde) (\d+)$/) || [];
  return word ? t(`${word} {0}`, number) : t(name);
};
const playerName = (name) => (name === "FREILOS" ? t("FREILOS") : name);

// Variable für das aktuell geöffnete Event (wird innerhalb dieser Datei genutzt)
let currentId = null;
let currentPlayers = []; // Spieler des geöffneten Events
let currentName = "";
let returnScroll = null; // Stelle im Spielplan, an der „Spielen“ getippt wurde

// Meldet abgelehnte oder fehlgeschlagene Datenbankzugriffe (nicht beim Abmelden)
const reportError = (message) => (error) => {
  console.error(message, error);
  if (auth.currentUser) toast(message, "error");
};
const loadFailed = reportError(t("Turnier konnte nicht geladen werden."));
const saveFailed = reportError(t("Turnier konnte nicht gespeichert werden."));

function requireOnline(message = t("Turniere brauchen eine Internetverbindung.")) {
  if (!isOnline()) toast(message, "error");
  return isOnline();
}

function warnIfDraw(m) {
  const s1 = parseInt(m.s1);
  if (!isNaN(s1) && s1 === parseInt(m.s2)) {
    toast(t("Gleichstand: Hier braucht es einen Sieger."), "error");
  }
}

// --- 3. EVENT-MANAGER LOGIK (Aus all_events) ---
window.generateEvent = () => {
  if (!requireOnline()) return;
  const name = document.getElementById("event-name").value;
  const mode = document.getElementById("event-mode").value;
  const players = document
    .getElementById("event-players")
    .value.split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");

  if (!name || players.length < 2) {
    return toast(t("Bitte Turniername und mindestens 2 Spieler eingeben."), "error");
  }
  const uniqueNames = new Set(players.map((p) => p.toLowerCase()));
  if (uniqueNames.size !== players.length) {
    return toast(t("Jeder Spielername darf nur einmal vorkommen."), "error");
  }

  let eventData = {
    name,
    mode,
    players,
    uid: currentUser.uid,
    createdAt: Date.now(),
    finals: { unlocked: false },
  };

  // --- INTERNE HILFSFUNKTION: FAIR ROTATION ---
  // Diese Funktion sortiert die Spiele so, dass Spieler mit der längsten Pause priorisiert werden
  const getFairRotationMatches = (matches, allPlayers) => {
    let pool = [...matches].sort(() => Math.random() - 0.5); // Grundmischung
    let sorted = [];
    let lastPlayed = {};

    // Initialisieren: Jeder Spieler hat "unendlich" lange nicht gespielt (-100)
    allPlayers.forEach((p) => (lastPlayed[p] = -100));

    while (pool.length > 0) {
      let bestIdx = 0;
      let maxWaitTime = -1;

      for (let i = 0; i < pool.length; i++) {
        const m = pool[i];
        // Wartezeit berechnen: Wie viele Spiele ist es her, seit p1 und p2 dran waren?
        const waitTime =
          sorted.length - lastPlayed[m.p1] + (sorted.length - lastPlayed[m.p2]);

        if (waitTime > maxWaitTime) {
          maxWaitTime = waitTime;
          bestIdx = i;
        }
      }

      const picked = pool.splice(bestIdx, 1)[0];
      // Markieren, dass diese Spieler JETZT (beim aktuellen Index) gespielt haben
      lastPlayed[picked.p1] = sorted.length;
      lastPlayed[picked.p2] = sorted.length;
      sorted.push(picked);
    }
    return sorted;
  };

  if (mode === "knockout") {
    eventData.koRounds = createKOBracket(players);
    eventData.finals.unlocked = true;
    checkAllFreilosLocally(eventData.koRounds);
  } else {
    const pairs = [];
    for (let i = 0; i < players.length; i++) {
      for (let j = i + 1; j < players.length; j++) {
        pairs.push({ p1: players[i], p2: players[j], s1: "", s2: "" });
      }
    }

    const multiplier =
      mode === "groups" && document.getElementById("group-rounds").value === "2"
        ? 2
        : 1;

    let finalPairs = [...pairs];
    if (multiplier === 2) {
      pairs.forEach((p) =>
        finalPairs.push({ p1: p.p2, p2: p.p1, s1: "", s2: "" }),
      );
    }

    const count = mode === "league" ? 12 : 1;
    eventData.days = [];

    for (let d = 1; d <= count; d++) {
      // Hier wird die Fair Rotation auf den aktuellen Spieltag angewendet
      const balancedMatches = getFairRotationMatches(finalPairs, players);

      eventData.days.push({
        round: mode === "league" ? "Spieltag " + d : "Gruppenphase",
        matches: JSON.parse(JSON.stringify(balancedMatches)),
        locked: false,
      });
    }
  }

  push(ref(db, "all_events"), eventData)
    .then(() => showView("view-creator"))
    .catch(saveFailed);
};

window.toggleGroupOptions = () => {
  const mode = document.getElementById("event-mode").value;
  document.getElementById("group-options").style.display =
    mode === "groups" ? "block" : "none";
};

window.deleteEvent = async (id) => {
  if (!requireOnline()) return;
  if (await askConfirm(t("Event wirklich löschen?"), t("Löschen"), t("Abbrechen"))) {
    remove(ref(db, "all_events/" + id)).catch(
      reportError(t("Turnier konnte nicht gelöscht werden.")),
    );
  }
};

function createKOBracket(players) {
  let shuffled = [...players].sort(() => Math.random() - 0.5);
  let size = Math.pow(2, Math.ceil(Math.log2(shuffled.length)));
  let slots = Array(size).fill("FREILOS");
  for (let i = 0; i < shuffled.length; i++) slots[i] = shuffled[i];
  let firstRound = [];
  for (let i = 0; i < size / 2; i++)
    firstRound.push({ p1: slots[i], p2: slots[size - 1 - i], s1: "", s2: "" });
  let rounds = { Runde_1: firstRound };
  let rCount = 2;
  for (let s = firstRound.length / 2; s >= 1; s /= 2) {
    let nextR = [];
    for (let i = 0; i < s; i++)
      nextR.push({ p1: "?", p2: "?", s1: "", s2: "" });
    rounds["Runde_" + rCount] = nextR;
    rCount++;
  }
  return rounds;
}

function checkAllFreilosLocally(rounds) {
  const roundKeys = Object.keys(rounds).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );
  roundKeys.forEach((rKey) => {
    rounds[rKey].forEach((m, i) => {
      let winner = null;
      if (m.p2 === "FREILOS" && m.p1 !== "?" && m.p1 !== "FREILOS") {
        m.s1 = "1";
        m.s2 = "0";
        winner = m.p1;
      } else if (m.p1 === "FREILOS" && m.p2 !== "?" && m.p2 !== "FREILOS") {
        m.s1 = "0";
        m.s2 = "1";
        winner = m.p2;
      }
      if (winner) {
        const nextR = "Runde_" + (parseInt(rKey.split("_")[1]) + 1);
        if (rounds[nextR]) {
          const nextIdx = Math.floor(i / 2);
          const slot = i % 2 === 0 ? "p1" : "p2";
          rounds[nextR][nextIdx][slot] = winner;
        }
      }
    });
  });
}

window.openEvent = (id) => {
  if (!requireOnline()) return;
  currentId = id;
  showView("view-event");

  // get statt onValue: Lädt die Daten nur einmal beim Öffnen!
  get(ref(db, "all_events/" + id)).then((snap) => {
    const ev = snap.val();
    if (!ev) return;
    currentPlayers = ev.players;
    currentName = ev.name;
    document.getElementById("active-event-title").innerHTML =
      `<span>${esc(ev.name)}</span>`;

    if (ev.mode === "knockout") {
      document.getElementById("league-container").style.display = "none";
      document.getElementById("ko-container").style.display = "block";
      renderKO(ev.koRounds);
    } else {
      document.getElementById("league-container").style.display = "block";
      document.getElementById("ko-container").style.display = "none";
      renderLeague(ev); // Baut den Spielplan einmalig auf
    }
    if (returnScroll !== null) window.scrollTo(0, returnScroll);
    returnScroll = null;
  }).catch(loadFailed);
};

// --- SPIELEN IM COUNTER ---
// Zeile unter einem offenen Spiel: „Spielen“ oder das wartende Ergebnis
function playRow(path, m) {
  const waiting = Object.values(pendingEntries(currentUser.uid)).find(
    ({ tournament: t }) => t && t.eventId === currentId && t.path === path,
  )?.tournament;
  if (waiting) {
    return `<div class="play-row">${t("⏳ {0} : {1} wird eingetragen", esc(waiting.s1), esc(waiting.s2))}</div>`;
  }
  if (!isPlayable(m)) return "";
  return `<div class="play-row"><button type="button" class="play-btn" data-path="${esc(path)}" data-p1="${esc(m.p1)}" data-p2="${esc(m.p2)}">${t("Spielen")}</button></div>`;
}

const eventView = document.getElementById("view-event");
eventView.addEventListener("click", (event) => {
  const button = event.target.closest(".play-btn");
  if (!button) return;
  const { path, p1, p2 } = button.dataset;
  returnScroll = window.scrollY;
  window.openTournamentSetup({
    eventId: currentId,
    eventName: currentName,
    path,
    p1,
    p2,
  });
});

// Ist ein Ergebnis von Hand eingetragen, verschwindet „Spielen“
eventView.addEventListener("input", (event) => {
  const row = event.target.closest(".match-row");
  const playRowEl = row?.nextElementSibling;
  if (!playRowEl?.classList.contains("play-row")) return;
  playRowEl.hidden = [...row.querySelectorAll("input")].every((i) => i.value);
});

// Nach einem Turnierspiel oder aus dem Setup zurück zum Spielplan
window.returnToEvent = (id) => {
  if (isOnline()) window.openEvent(id);
  else window.showView("view-creator");
};

// Ein Ergebnis aus der Warteschlange ist angekommen
window.addEventListener("tournamentresult", ({ detail }) => {
  if (detail === currentId && eventView.classList.contains("active")) {
    window.openEvent(detail);
  }
});

// Tabelle aus allen eingetragenen Ergebnissen
function calculateTable(ev) {
  const stats = ev.players.map((p) => ({ name: p, sp: 0, diff: 0, pkt: 0 }));
  if (ev.days) {
    ev.days.forEach((day) => {
      day.matches.forEach((m) => {
        const s1 = parseInt(m.s1),
          s2 = parseInt(m.s2);
        if (!isNaN(s1) && !isNaN(s2)) {
          let p1 = stats.find((s) => s.name === m.p1),
            p2 = stats.find((s) => s.name === m.p2);
          if (p1 && p2) {
            p1.sp++;
            p2.sp++;
            p1.diff += s1 - s2;
            p2.diff += s2 - s1;
            if (s1 > s2) p1.pkt += 2;
            else if (s2 > s1) p2.pkt += 2;
            else {
              p1.pkt++;
              p2.pkt++;
            }
          }
        }
      });
    });
  }
  stats.sort((a, b) => b.pkt - a.pkt || b.diff - a.diff);
  return stats;
}

function renderLeague(ev) {
  const activeIds = Array.from(
    document.querySelectorAll(".day-content.active"),
  ).map((el) => el.id);

  const stats = calculateTable(ev);

  let h = "";
  if (ev.days) {
    ev.days.forEach((day, dIdx) => {
      const currentContentId = `day-content-${dIdx}`;
      const isActive = activeIds.includes(currentContentId) ? "active" : "";
      const arrow = activeIds.includes(currentContentId) ? "▲" : "▼";

      // --- FORTSCHRITT BERECHNEN ---
      const totalMatches = day.matches.length;
      const completedMatches = day.matches.filter(
        (m) => m.s1 !== "" && m.s2 !== "",
      ).length;
      const percent =
        totalMatches > 0
          ? Math.round((completedMatches / totalMatches) * 100)
          : 0;

      h += `<div class="day-section">
              <div class="day-header" onclick="toggleDay(${dIdx})">
                <strong>${esc(roundName(day.round))}</strong>
                <div style="display:flex; align-items:center; gap:10px;">
                  <span style="font-size:0.7rem; color:var(--gold); opacity:0.8;">${percent}%</span>
                  <span id="arrow-${dIdx}">${arrow}</span>
                </div>
              </div>
              <div id="${currentContentId}" class="day-content ${isActive}">
                <div class="progress-container">
                  <div class="progress-bar-bg">
                    <div class="progress-bar-fill" style="width: ${percent}%"></div>
                  </div>
                  <div class="progress-info">${t("{0} / {1} Spiele fertig", completedMatches, totalMatches)}</div>
                </div>

                ${day.matches
                  .map(
                    (m, mIdx) => `
                  <div class="match-row">
                    <div>${esc(playerName(m.p1))}</div>
                    <div class="score-box">
                      <input type="number" value="${esc(m.s1)}" oninput="updateScore(${dIdx}, ${mIdx}, 's1', this.value)">
                      :
                      <input type="number" value="${esc(m.s2)}" oninput="updateScore(${dIdx}, ${mIdx}, 's2', this.value)">
                    </div>
                    <div>${esc(playerName(m.p2))}</div>
                  </div>
                  ${playRow(`days/${dIdx}/matches/${mIdx}`, m)}`,
                  )
                  .join("")}
              </div>
            </div>`;
    });
  }

  document.getElementById("schedule-content").innerHTML = h;

  if (!ev.finals || !ev.finals.unlocked) {
    document.getElementById("schedule-content").innerHTML +=
      `<button class="primary" onclick="unlockLeagueFinals()">${t("Finalturnier starten")}</button>`;
    document.getElementById("final-area").innerHTML = "";
  } else {
    renderFinalMatches(ev.finals);
  }

  updateOnlyStatsAndRecords(ev);
}
window.modRec = (playerIndex, type, val) => {
  if (!requireOnline()) return;
  const player = currentPlayers[playerIndex];
  if (!player || !type || !currentId) return;

  const playerRecordRef = ref(
    db,
    `all_events/${currentId}/playerRecords/${recordKey(player)}`,
  );

  get(playerRecordRef)
    .then((snap) => {
      // Sicherstellen, dass wir ein Objekt haben, auch wenn der Spieler neu ist
      const data = snap.val() || { m180: 0, hf: 0, sl: 0 };

      // Wert berechnen
      let newVal = (parseInt(data[type]) || 0) + val;
      if (newVal < 0) newVal = 0;

      // Nur das eine Feld updaten
      return update(playerRecordRef, { [type]: newVal }).then(() => {
        // Wichtig: Wir laden das Event neu, um die Tabelle zu refreshen
        return get(ref(db, "all_events/" + currentId)).then((eventSnap) => {
          updateOnlyStatsAndRecords(eventSnap.val());
        });
      });
    })
    .catch(saveFailed);
};
window.toggleDay = (idx) => {
  const el = document.getElementById(`day-content-${idx}`);
  if (!el) return;
  const isActive = el.classList.toggle("active");
  document.getElementById(`arrow-${idx}`).textContent = isActive ? "▲" : "▼";
};
window.updateScore = (dIdx, mIdx, side, val) => {
  if (!requireOnline(t("Offline: Ergebnis wurde nicht gespeichert."))) return;
  update(ref(db, `all_events/${currentId}/days/${dIdx}/matches/${mIdx}`), {
    [side]: val,
  }).catch(saveFailed);

  get(ref(db, "all_events/" + currentId)).then((snap) => {
    const ev = snap.val();
    updateOnlyStatsAndRecords(ev);

    // Fortschritt berechnen
    const day = ev.days[dIdx];
    const total = day.matches.length;
    const done = day.matches.filter((m) => m.s1 !== "" && m.s2 !== "").length;
    const percent = Math.round((done / total) * 100);

    // 1. Balken und Info-Text (im ausklappbaren Bereich)
    const container = document.querySelector(
      `#day-content-${dIdx} .progress-bar-fill`,
    );
    const info = document.querySelector(`#day-content-${dIdx} .progress-info`);
    if (container) container.style.width = percent + "%";
    if (info) info.innerText = t("{0} / {1} Spiele fertig", done, total);

    // 2. DIE %-ANZEIGE IM HEADER (Die kleine Zahl neben dem Pfeil)
    // Wir suchen den Header des aktuellen Spieltags
    const dayHeader = document.querySelector(
      `.day-header[onclick="toggleDay(${dIdx})"]`,
    );
    if (dayHeader) {
      // Wir suchen das span innerhalb der Flex-Box (das erste span ist die %-Anzeige)
      const percentLabel = dayHeader.querySelector("div span:first-child");
      if (percentLabel) {
        percentLabel.innerText = percent + "%";
      }
    }
  }).catch(loadFailed);
};
window.unlockLeagueFinals = () => {
  if (!requireOnline()) return;
  get(ref(db, "all_events/" + currentId)).then((snap) => {
    const [p1, p2, p3, p4] = calculateTable(snap.val()).map((s) => s.name);
    // Ab 4 Spielern mit Halbfinale, sonst direktes Finale der ersten beiden
    const finals = p4
      ? {
          unlocked: true,
          semi1: { p1, p2: p4, s1: "", s2: "" },
          semi2: { p1: p2, p2: p3, s1: "", s2: "" },
          final: { p1: "?", p2: "?", s1: "", s2: "" },
        }
      : { unlocked: true, final: { p1, p2, s1: "", s2: "" } };
    return set(ref(db, `all_events/${currentId}/finals`), finals).then(() =>
      openEvent(currentId),
    );
  }).catch(saveFailed);
};
function renderFinalMatches(f) {
  const semis = ["semi1", "semi2"]
    .filter((key) => f[key])
    .map(
      (key, i) => `
            <div class="final-match-card">
                <div class="match-row">
                    <span class="player-name">${esc(f[key].p1)}</span>
                    <div class="score-box">
                        <input type="number" value="${esc(f[key].s1)}" oninput="updateF('${key}','s1',this.value)">
                        <span>:</span>
                        <input type="number" value="${esc(f[key].s2)}" oninput="updateF('${key}','s2',this.value)">
                    </div>
                    <span class="player-name right">${esc(f[key].p2)}</span>
                </div>
                ${playRow(`finals/${key}`, f[key])}
                <div class="match-info-label">${t("Halbfinale {0}", i + 1)}</div>
            </div>`,
    )
    .join("");

  document.getElementById("final-area").innerHTML = `
    <div class="finals-container">
        <div class="finals-header">
            <span class="finals-title">${t("Der Finaltag")}</span>
        </div>

        <div class="finals-main-section">
            
            ${semis}

            <div class="final-match-card gold-border">
                <div class="match-row">
                    <span class="player-name" style="font-size: 1.3rem; color: var(--gold);">${esc(f.final.p1)}</span>
                    <div class="score-box">
                        <input type="number" value="${esc(f.final.s1)}" oninput="updateF('final','s1',this.value)">
                        <span>:</span>
                        <input type="number" value="${esc(f.final.s2)}" oninput="updateF('final','s2',this.value)">
                    </div>
                    <span class="player-name right" style="font-size: 1.3rem; color: var(--gold);">${esc(f.final.p2)}</span>
                </div>
                ${playRow("finals/final", f.final)}
                <div class="match-info-label" style="font-size: 1rem;">${t("Finale")}</div>
            </div>

        </div>

        <div style="text-align: center; margin-top: 30px;">
            <button style="color:var(--danger); background:none; border:1px solid var(--danger); padding: 8px 15px; border-radius: 8px; cursor:pointer; font-size:0.8rem; opacity: 0.7;" 
                    onclick="resetFinals()">
                ${t("Finaltag abbrechen")}
            </button>
        </div>
    </div>`;
}
window.updateF = (m, s, v) => {
  if (!requireOnline(t("Offline: Ergebnis wurde nicht gespeichert."))) return;
  const finalsRef = ref(db, `all_events/${currentId}/finals`);
  update(ref(db, `all_events/${currentId}/finals/${m}`), { [s]: v })
    .then(() => get(finalsRef))
    .then((snap) => {
      const f = snap.val();
      warnIfDraw(f[m]);

      // Direktes Finale ohne Halbfinale: nichts weiter zu berechnen
      if (!f.semi1 || !f.semi2) return;

      // Ohne Sieger (Ergebnis fehlt oder Gleichstand) bleibt der Platz offen
      const p1 = getWinner(f.semi1) ?? "?";
      const p2 = getWinner(f.semi2) ?? "?";
      if (f.final.p1 === p1 && f.final.p2 === p2) return;

      return update(ref(db, `all_events/${currentId}/finals/final`), { p1, p2 })
        .then(() => get(finalsRef))
        .then((updated) => renderFinalMatches(updated.val()));
    })
    .catch(saveFailed);
};
window.resetFinals = async () => {
  if (!requireOnline()) return;
  if (await askConfirm(t("Finaltag wirklich abbrechen?"))) {
    // Referenz zum Firebase-Pfad
    const finalRef = ref(db, `all_events/${currentId}/finals`);

    // Setzt unlocked auf false, damit der Spielplan wieder erscheint
    update(finalRef, { unlocked: false })
      .then(() => {
        console.log("Finaltag abgebrochen");
        openEvent(currentId); // Lädt die Ansicht neu
      })
      .catch((error) => {
        console.error("Fehler:", error);
        toast(t("Abbrechen fehlgeschlagen."), "error");
      });
  }
};
function renderKO(rounds) {
  let h = `<h2 style="text-align:center; color:var(--gold);">${t("Turnier-Baum")}</h2>`;
  Object.keys(rounds)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .forEach((r) => {
      h += `<div class="section-title" style="text-align:center; color:var(--gold); font-weight:bold; text-transform:uppercase;">${esc(roundName(r.replace("_", " ")))}</div>`;
      rounds[r].forEach((m, i) => {
        h += `<div class="match-row"><div>${esc(playerName(m.p1))}</div><div class="score-box"><input type="number" value="${esc(m.s1)}" oninput="updateKO('${r}', ${i}, 's1', this.value)">:<input type="number" value="${esc(m.s2)}" oninput="updateKO('${r}', ${i}, 's2', this.value)"></div><div>${esc(playerName(m.p2))}</div></div>${playRow(`koRounds/${r}/${i}`, m)}`;
      });
    });
  document.getElementById("ko-container").innerHTML = h;
}
window.updateKO = (r, i, s, v) => {
  if (!requireOnline(t("Offline: Ergebnis wurde nicht gespeichert."))) return;
  const roundsPath = `all_events/${currentId}/koRounds`;
  update(ref(db, `${roundsPath}/${r}/${i}`), { [s]: v })
    .then(() => get(ref(db, roundsPath)))
    .then((snap) => {
      const rounds = snap.val();
      const m = rounds[r][i];
      warnIfDraw(m);

      const nextRKey = "Runde_" + (parseInt(r.split("_")[1]) + 1);
      const nextIdx = Math.floor(i / 2);
      const slot = i % 2 === 0 ? "p1" : "p2";
      if (!rounds[nextRKey]) return;

      // Ohne Sieger (Ergebnis fehlt oder Gleichstand) bleibt der Platz offen
      const winner =
        m.p1 !== "?" && m.p2 !== "?" ? (getWinner(m) ?? "?") : "?";
      if (rounds[nextRKey][nextIdx][slot] === winner) return;

      return update(ref(db, `${roundsPath}/${nextRKey}/${nextIdx}`), {
        [slot]: winner,
      }).then(() => {
        triggerFreilosCheck(nextRKey, nextIdx);
        openEvent(currentId);
      });
    })
    .catch(saveFailed);
};

function triggerFreilosCheck(rKey, i) {
  get(ref(db, `all_events/${currentId}/koRounds/${rKey}/${i}`)).then((snap) => {
    const m = snap.val();
    if (!m) return;
    let winner = null;
    if (m.p2 === "FREILOS" && m.p1 !== "?" && m.p1 !== "FREILOS") {
      winner = m.p1;
      update(ref(db, `all_events/${currentId}/koRounds/${rKey}/${i}`), {
        s1: "1",
        s2: "0",
      });
    } else if (m.p1 === "FREILOS" && m.p2 !== "?" && m.p2 !== "FREILOS") {
      winner = m.p2;
      update(ref(db, `all_events/${currentId}/koRounds/${rKey}/${i}`), {
        s1: "0",
        s2: "1",
      });
    }
    if (winner) {
      const nextRKey = "Runde_" + (parseInt(rKey.split("_")[1]) + 1);
      const nextIdx = Math.floor(i / 2);
      const slot = i % 2 === 0 ? "p1" : "p2";
      get(ref(db, `all_events/${currentId}/koRounds/${nextRKey}`)).then(
        (nextSnap) => {
          if (nextSnap.exists())
            update(
              ref(
                db,
                `all_events/${currentId}/koRounds/${nextRKey}/${nextIdx}`,
              ),
              { [slot]: winner },
            )
              .then(() => triggerFreilosCheck(nextRKey, nextIdx))
              .catch(saveFailed);
        },
      );
    }
  }).catch(saveFailed);
}
function updateOnlyStatsAndRecords(ev) {
  // 1. Stats berechnen (Bleibt gleich)
  const stats = calculateTable(ev);

  // 2. Tabelle rendern
  document.getElementById("league-table-area").innerHTML =
    `<div class="table-wrapper"><table><thead><tr><th>#</th><th style="text-align:left">${t("Spieler")}</th><th>${t("SP.")}</th><th>+/-</th><th>${t("PKT.")}</th></tr></thead><tbody>${stats.map((s, i) => `<tr><td class="rank-cell ${i < 4 ? "qualify" : ""}">${i + 1}</td><td style="text-align:left; font-weight:bold;">${esc(s.name)}</td><td>${s.sp}</td><td>${s.diff}</td><td><strong>${s.pkt}</strong></td></tr>`).join("")}</tbody></table></div>`;

  // 3. Bestleistungen (Records) rendern
  if (ev.mode === "league" || ev.mode === "groups") {
    let recHTML = "";
    const currentRecs = ev.playerRecords || {};

    ev.players.forEach((p, pIdx) => {
      // SICHERHEITS-CHECK: Falls Werte fehlen, setze 0 (verhindert 'undefined' Layout-Fehler)
      const raw = currentRecs[recordKey(p)] || {};
      const r = {
        m180: raw.m180 || 0,
        hf: raw.hf || 0,
        sl: raw.sl || 0,
      };

      recHTML += `
        <tr>
          <td style="text-align:left; font-weight:bold; font-size:0.8rem;">${esc(p)}</td>
          <td>
            <button class="rec-btn" onclick="window.modRec(${pIdx},'m180',1)">+1</button>
            <span class="rec-num" onclick="window.modRec(${pIdx},'m180',-1)">${r.m180}</span>
          </td>
          <td>
            <button class="rec-btn" onclick="window.modRec(${pIdx},'hf',1)">+1</button>
            <span class="rec-num" onclick="window.modRec(${pIdx},'hf',-1)">${r.hf}</span>
          </td>
          <td>
            <button class="rec-btn" onclick="window.modRec(${pIdx},'sl',1)">+1</button>
            <span class="rec-num" onclick="window.modRec(${pIdx},'sl',-1)">${r.sl}</span>
          </td>
        </tr>`;
    });

    const recordsBody = document.getElementById("records-body");
    if (recordsBody) {
      recordsBody.innerHTML = recHTML;
      // Sicherstellen, dass die Area sichtbar ist
      document.getElementById("records-area").style.display = "block";
    }
  }
}
