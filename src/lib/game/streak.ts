/** Séries sans culpabilité: un jour de repos par semaine glissante, deux jours manqués d'affilée interrompent. */
import { addDays, diffDays } from "./periods";

export interface Streak { current: number; best: number; restUsed: number; lastReadDay: string | null; alive: boolean }

/** Le jour manqué `missed` peut-il être rattrapé? Aucun repos utilisé dans les 7 jours précédents. */
const graceOk = (lastGrace: string | null, missed: string) => lastGrace === null || diffDays(lastGrace, missed) > 7;

/**
 * Parcourt les jours lus dans l'ordre; `onDay` reçoit la longueur de la série en cours à chaque jour lu
 * (utile pour dater les badges de série).
 */
export function computeStreak(readDays: string[], today: string, onDay?: (day: string, run: number) => void): Streak {
  const days = [...new Set(readDays)].filter((d) => d <= today).sort();
  let run = 0, best = 0, rest = 0, last: string | null = null, lastGrace: string | null = null;
  for (const day of days) {
    const gap = last === null ? 0 : diffDays(last, day);
    if (gap === 1) run++;
    else if (gap === 2 && graceOk(lastGrace, addDays(last!, 1))) { run++; rest++; lastGrace = addDays(last!, 1); }
    else { run = 1; rest = 0; }
    best = Math.max(best, run);
    last = day;
    onDay?.(day, run);
  }
  if (last === null) return { current: 0, best: 0, restUsed: 0, lastReadDay: null, alive: false };
  const gap = diffDays(last, today);
  const alive = gap <= 1 || (gap === 2 && graceOk(lastGrace, addDays(today, -1)));
  return { current: alive ? run : 0, best, restUsed: alive ? rest : 0, lastReadDay: last, alive };
}

/** Plus longue série DANS une période (défi `streak`): mêmes règles, bornée aux jours de la période. */
export function bestStreakIn(readDays: string[], start: string, end: string): number {
  return computeStreak(readDays.filter((d) => d >= start && d <= end), end).best;
}
