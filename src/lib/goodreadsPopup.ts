"use client";

export const AUTOSYNC_KEY = "br:autosync";
export const SYNC_PENDING_EVENT = "br:sync-pending";
export const SYNC_DONE_EVENT = "br:goodreads-done";

/** Le script automatique est-il installé sur CET appareil ? (choix déclaré dans les Réglages, par appareil.) */
export const autoSyncEnabled = () => {
  try {
    return localStorage.getItem(AUTOSYNC_KEY) === "1";
  } catch {
    return false;
  }
};

/** Prévient l'appli quand la fenêtre Goodreads se ferme (le script a fini): elle recharge alors ses données. */
function watchClose(w: Window) {
  const started = Date.now();
  const timer = setInterval(() => {
    if (w.closed) {
      clearInterval(timer);
      window.dispatchEvent(new Event(SYNC_DONE_EVENT));
    } else if (Date.now() - started > 3 * 60_000) {
      clearInterval(timer); // le script n'a pas répondu: on arrête de surveiller
    }
  }, 600);
}

/**
 * Ouvre une petite fenêtre Goodreads, où le script automatique envoie les changements en attente puis la ferme.
 * `full`: relit aussi toute la bibliothèque Goodreads (bouton «Synchroniser»).
 * Sans le script (ou si le navigateur bloque la fenêtre), un bandeau propose d'ouvrir Goodreads avec un clic.
 * À appeler directement depuis un clic, sinon le navigateur bloque la fenêtre.
 */
export function requestGoodreadsSync(url = "https://www.goodreads.com/", opts: { full?: boolean } = {}) {
  const target = `${url}#${opts.full ? "brsync-full" : "brsync"}`;
  let opened: Window | null = null;
  if (autoSyncEnabled()) {
    opened = window.open(target, "brsync", "popup=yes,width=460,height=300");
  }
  if (opened) watchClose(opened);
  else window.dispatchEvent(new CustomEvent(SYNC_PENDING_EVENT, { detail: { url: target } }));
}
