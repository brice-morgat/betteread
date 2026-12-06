/** Décision de fermeture d'une feuille par glissement vers le bas (pure). */

export const DISMISS_DISTANCE = 80; // px
export const DISMISS_VELOCITY = 0.5; // px/ms
export const DISMISS_MIN_FLICK = 24; // px: un coup de doigt rapide doit au moins bouger un peu

/** dy: déplacement vertical (positif = vers le bas), ms: durée du geste. */
export function shouldDismiss(dy: number, ms: number): boolean {
  if (!Number.isFinite(dy) || dy <= 0) return false;
  if (dy >= DISMISS_DISTANCE) return true;
  const velocity = dy / Math.max(ms, 1);
  return dy >= DISMISS_MIN_FLICK && velocity >= DISMISS_VELOCITY;
}

/** Déplacement appliqué à la feuille pendant le geste: jamais vers le haut. */
export function dragOffset(dy: number): number {
  return Number.isFinite(dy) && dy > 0 ? dy : 0;
}
