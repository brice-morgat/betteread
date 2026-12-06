/** Objectifs de lecture annuels: calculs purs, sans accès base. */

// Les dates Goodreads sont à minuit UTC et celles de l'app en heure réelle: vues de Paris, elles tombent dans la bonne année.
export const GOAL_TIMEZONE = "Europe/Paris";
export const GOAL_MIN_YEAR = 2000;
export const GOAL_MAX_TARGET = 1000;

function parts(date: Date, tz: string) {
  const [year, month, day] = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(date)
    .split("-")
    .map(Number);
  return { year, month, day };
}

export function yearOf(date: Date, tz: string = GOAL_TIMEZONE): number {
  return parts(date, tz).year;
}

export function currentYear(now: Date = new Date(), tz: string = GOAL_TIMEZONE): number {
  return yearOf(now, tz);
}

export function countReadInYear(
  rows: { finishedAt: Date | null }[],
  year: number,
  tz: string = GOAL_TIMEZONE,
): { counted: number; undated: number } {
  let counted = 0;
  let undated = 0;
  for (const { finishedAt } of rows) {
    if (!finishedAt) undated++;
    else if (yearOf(finishedAt, tz) === year) counted++;
  }
  return { counted, undated };
}

export interface GoalProgress {
  year: number;
  target: number;
  read: number;
  /** floor(lus/objectif*100), non plafonné: 99,6 % ne s'affiche jamais 100 %. */
  percent: number;
  /** Plafonné à 100, pour la largeur de la barre et aria-valuenow. */
  barPercent: number;
  remaining: number;
  reached: boolean;
  period: "past" | "current" | "future";
  /** lus - attendu; null hors année en cours ou si l'objectif est atteint. */
  paceDelta: number | null;
  undated: number;
}

export function computeGoalProgress(
  goal: { year: number; target: number },
  counts: { counted: number; undated: number },
  now: Date = new Date(),
  tz: string = GOAL_TIMEZONE,
): GoalProgress {
  const { year, target } = goal;
  const read = counts.counted;
  const percent = Math.floor((read / target) * 100);
  const reached = read >= target;
  const nowParts = parts(now, tz);
  const period = year < nowParts.year ? "past" : year > nowParts.year ? "future" : "current";

  let paceDelta: number | null = null;
  if (period === "current" && !reached) {
    const dayOfYear =
      (Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day) - Date.UTC(nowParts.year, 0, 1)) / 86_400_000 + 1;
    const daysInYear = (Date.UTC(nowParts.year + 1, 0, 1) - Date.UTC(nowParts.year, 0, 1)) / 86_400_000;
    paceDelta = read - Math.round((target * dayOfYear) / daysInYear);
  }

  return {
    year,
    target,
    read,
    percent,
    barPercent: Math.min(percent, 100),
    remaining: Math.max(target - read, 0),
    reached,
    period,
    paceDelta,
    undated: counts.undated,
  };
}

export function paceLabel(p: GoalProgress): string | null {
  const d = p.paceDelta;
  if (d === null) return null;
  if (d === 0) return "Dans les temps";
  const n = Math.abs(d);
  return `${n} livre${n > 1 ? "s" : ""} ${d > 0 ? "d'avance" : "de retard"}`;
}

/** « 1 livre », « 3 livres ». */
export function livres(n: number): string {
  return `${n} livre${n > 1 ? "s" : ""}`;
}

/** « 3 sur 12 livres », « 1 livre sur 12 »: le pluriel suit le nombre qui précède « livre(s) ». */
export function progressText(read: number, target: number): string {
  return read === 1 ? `1 livre sur ${target}` : `${read} sur ${target} livre${target > 1 ? "s" : ""}`;
}
