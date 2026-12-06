/** Sondage léger des notifications (fonctions pures, partagées par la route et le client). */

export const PULSE_INTERVAL_MS = 45_000;
export const PULSE_MAX_BACKOFF_MS = 5 * 60_000;
/** Événement de fenêtre: demande un sondage immédiat (après « marquer lu », une publication...). */
export const PULSE_EVENT = "br:pulse";

export const pulseEtag = (p: { unread: number; latest: string | null }) => `W/"${p.unread}-${p.latest ?? "0"}"`;

/** Délai avant le prochain sondage; `null` = arrêt (onglet masqué ou hors ligne). Recul exponentiel jusqu'à 5 min. */
export function nextDelay(failures: number, visible: boolean, online: boolean): number | null {
  if (!visible || !online) return null;
  if (failures <= 0) return PULSE_INTERVAL_MS;
  return Math.min(PULSE_INTERVAL_MS * 2 ** Math.min(failures, 10), PULSE_MAX_BACKOFF_MS);
}
