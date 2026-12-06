/** Page ou pourcentage entier, borné à l'exemplaire en cours. */
export function progressStep(current: number, step: number, maximum: number) {
  return Math.max(0, Math.min(maximum, Math.round(current + step)));
}
