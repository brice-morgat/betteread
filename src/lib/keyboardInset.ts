/** Logique pure du clavier virtuel (iOS: le visual viewport rétrécit, pas le layout viewport). */

/** En dessous, l'écart vient d'une barre d'adresse qui se replie, pas d'un clavier. */
export const KEYBOARD_MIN_INSET = 120;

/** Hauteur masquée en bas par le clavier: innerHeight - hauteur visible - décalage haut du visual viewport. */
export function keyboardInset(innerHeight: number, vv: { height: number; offsetTop: number }): number {
  const inset = innerHeight - vv.height - vv.offsetTop;
  return Number.isFinite(inset) && inset > 0 ? Math.round(inset) : 0;
}

export function isKeyboardOpen(inset: number): boolean {
  return inset >= KEYBOARD_MIN_INSET;
}
