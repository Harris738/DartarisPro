// Gemeinsame Helfer für die Oberfläche

import { t } from "./i18n.js";

// Neutrales Profilbild, falls noch keines hochgeladen wurde
export const DEFAULT_AVATAR =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#222"/><circle cx="50" cy="38" r="18" fill="#d4af37"/><path d="M15 95a35 32 0 0 1 70 0z" fill="#d4af37"/></svg>',
  );

// Macht Texte (z.B. Spielernamen) sicher, bevor sie in HTML eingesetzt werden
export function esc(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}

let toastTimeout = null;

// Kurze Meldung am oberen Rand (blockiert das Spiel nicht)
export function toast(message, type = "info") {
  let el = document.getElementById("fc-toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "fc-toast";
    el.setAttribute("role", "status");
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.className = `fc-toast is-visible is-${type}`;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => el.classList.remove("is-visible"), 3500);
}

// Fenster mit Eingabefeldern. onSubmit prüft und speichert und liefert bei
// einem Fehler dessen Text, das Fenster bleibt dann offen.
// fields: { name, label, type, value, max, inputmode, autocomplete }
// Liefert true, wenn es geklappt hat, und false beim Abbrechen.
export function askForm({ title, text, fields, okLabel, isDanger, onSubmit }) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = `modal-overlay fc-confirm fc-form${isDanger ? " is-danger" : ""}`;
    overlay.style.display = "flex";
    overlay.innerHTML = `
      <form class="modal-content" role="dialog" aria-modal="true" novalidate>
        <h3>${esc(title)}</h3>
        ${text ? `<p class="fc-form-text">${esc(text)}</p>` : ""}
        ${fields
          .map(
            ({ name, label, type, value, max, inputmode, autocomplete }) => `
          <label>${esc(label)}
            <input type="${type || "text"}" name="${name}" value="${esc(value)}"
              ${max ? `maxlength="${max}"` : ""} ${inputmode ? `inputmode="${inputmode}" autocapitalize="off"` : ""}
              autocomplete="${autocomplete}" />
          </label>`,
          )
          .join("")}
        <p class="fc-form-error" role="alert"></p>
        <div class="fc-confirm-actions">
          <button type="button" class="fc-modal-cancel">${t("Abbrechen")}</button>
          <button type="submit" class="fc-modal-ok">${esc(okLabel)}</button>
        </div>
      </form>`;
    const form = overlay.querySelector("form");
    const error = overlay.querySelector(".fc-form-error");
    const buttons = form.querySelectorAll("button");
    const close = (result) => {
      overlay.remove();
      resolve(result);
    };
    overlay.querySelector(".fc-modal-cancel").onclick = () => close(false);
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (buttons[1].disabled) return;
      buttons.forEach((button) => (button.disabled = true));
      error.innerText = "";
      const problem = await onSubmit(Object.fromEntries(new FormData(form)));
      if (!problem) return close(true);
      error.innerText = problem;
      buttons.forEach((button) => (button.disabled = false));
    };
    document.body.appendChild(overlay);
    // Oben ist das Feld immer zu sehen. Ohne preventScroll ruckt das iPhone.
    (form.querySelector("input") || buttons[0]).focus({
      preventScroll: window.innerHeight > 600,
    });
  });
}

// Rückfrage im App-Design, detail ist eine kurze Erklärung. Liefert true oder false.
export function askConfirm(
  message,
  okLabel = t("Ja"),
  cancelLabel = t("Nein"),
  detail = "",
) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "modal-overlay fc-confirm";
    overlay.style.display = "flex";
    overlay.innerHTML = `
      <div class="modal-content" role="dialog" aria-modal="true">
        <h3>${esc(message)}</h3>
        ${detail ? `<p class="fc-confirm-detail">${esc(detail)}</p>` : ""}
        <div class="fc-confirm-actions">
          <button type="button" class="fc-modal-cancel">${esc(cancelLabel)}</button>
          <button type="button" class="fc-modal-ok">${esc(okLabel)}</button>
        </div>
      </div>`;
    const close = (result) => {
      overlay.remove();
      resolve(result);
    };
    overlay.querySelector(".fc-modal-cancel").onclick = () => close(false);
    overlay.querySelector(".fc-modal-ok").onclick = () => close(true);
    document.body.appendChild(overlay);
    overlay.querySelector(".fc-modal-cancel").focus();
  });
}
