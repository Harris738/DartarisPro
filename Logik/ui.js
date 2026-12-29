// Gemeinsame Helfer für die Oberfläche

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

// Rückfrage im App-Design. Liefert true oder false.
export function askConfirm(message, okLabel = "Ja", cancelLabel = "Nein") {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "modal-overlay fc-confirm";
    overlay.style.display = "flex";
    overlay.innerHTML = `
      <div class="modal-content" role="dialog" aria-modal="true">
        <h3>${esc(message)}</h3>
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
