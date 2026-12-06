import { mkdirSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Garde-fou du quota Google Books: un compteur par jour UTC (mémoire + fichier pour survivre
 * au redémarrage). Au-delà du budget, on sert ce qui est en cache et on réessaie le lendemain.
 */
const DEFAULT_BUDGET = 600;

interface State {
  day: string;
  used: number;
}

let state: State | undefined;

const today = () => new Date().toISOString().slice(0, 10);

export const googleDailyBudget = () => {
  const n = Number(process.env.GOOGLE_DAILY_BUDGET);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_BUDGET;
};

const file = () =>
  path.join(
    process.env.CHARTS_CACHE_DIR || path.join(process.cwd(), process.env.NEXT_DIST_DIR || ".next", "cache", "betterread-lists"),
    "google-quota.json",
  );

// Les tests ne doivent ni lire ni écrire le compteur réel.
const persistent = () => !process.env.VITEST;

function load(): State {
  const day = today();
  if (state?.day === day) return state;
  state = { day, used: 0 };
  if (persistent()) {
    try {
      const saved = JSON.parse(readFileSync(file(), "utf8")) as State;
      if (saved.day === day && Number.isFinite(saved.used)) state = { day, used: saved.used };
    } catch {
      /* pas encore de compteur */
    }
  }
  return state;
}

/** Réserve `n` appels Google. Renvoie faux (sans rien consommer) si le budget du jour est épuisé. */
export function consumeGoogleBudget(n = 1): boolean {
  const s = load();
  if (s.used + n > googleDailyBudget()) return false;
  s.used += n;
  if (persistent()) {
    try {
      mkdirSync(path.dirname(file()), { recursive: true });
    } catch {
      /* lecture seule */
    }
    void writeFile(file(), JSON.stringify(s), "utf8").catch(() => {});
  }
  return true;
}

export const googleBudgetLeft = () => Math.max(0, googleDailyBudget() - load().used);

/** Remet le compteur à zéro en mémoire (tests). */
export function resetGoogleBudget() {
  state = undefined;
}
