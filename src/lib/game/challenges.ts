/** Défis temporels personnels et entre amis: calculs purs (spec 2). */
import { isReadingDay, sumDays, type DayAgg } from "./days";
import { addDays, diffDays, periodRange, shiftPeriod, weekdayIso, type PeriodKind } from "./periods";
import { bestStreakIn } from "./streak";
import { durationLabel } from "../readingTime";

export const METRICS = ["books", "minutes", "pages", "dayswithmin", "streak", "chapters"] as const;
export type Metric = (typeof METRICS)[number];
export type ChallengePeriod = PeriodKind | "custom";
export const MAX_ACTIVE_CHALLENGES = 10;
export const SOFT_ACTIVE_WARNING = 3;
export const MAX_MEMBERS = 10;

export const METRIC_LABELS: Record<Metric, string> = {
  books: "Livres", minutes: "Temps", pages: "Pages", dayswithmin: "Jours", streak: "Série", chapters: "Chapitres",
};
const BOUNDS: Record<Metric, [number, number]> = {
  books: [1, 365], minutes: [5, 44640], pages: [10, 100000], dayswithmin: [1, 366], streak: [2, 366], chapters: [1, 5000],
};

export interface ChallengeLike {
  metric: string; target: number; dailyMin: number | null; periodKind: string; startDay: string; endDay: string; doneAt?: Date | null;
}
export type ChallengeState = "upcoming" | "active" | "succeeded" | "missed";

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

/** Valeur atteinte sur la période du défi, à partir des jours agrégés. */
export function challengeValue(c: Pick<ChallengeLike, "metric" | "dailyMin" | "startDay" | "endDay">, days: Map<string, DayAgg>): number {
  const all = [...days.values()];
  const t = sumDays(all, c.startDay, c.endDay);
  switch (c.metric) {
    case "books": return t.booksFinished;
    case "minutes": return Math.floor(t.seconds / 60);
    case "pages": return t.pages;
    case "chapters": return t.chapters;
    case "dayswithmin": {
      const min = (c.dailyMin ?? 0) * 60;
      return all.filter((d) => d.day >= c.startDay && d.day <= c.endDay && d.seconds >= min && min > 0).length;
    }
    case "streak": return bestStreakIn(all.filter(isReadingDay).map((d) => d.day), c.startDay, c.endDay);
    default: return 0;
  }
}

export function challengeState(c: ChallengeLike, value: number, today: string): ChallengeState {
  if (c.doneAt || value >= c.target) return "succeeded";
  if (today < c.startDay) return "upcoming";
  if (today > c.endDay) return "missed";
  return "active";
}

/** Mêmes champs que `computeGoalProgress` pour réutiliser `GoalBar`. */
export function computeChallengeProgress(c: ChallengeLike, value: number, today: string) {
  const percent = Math.floor((value / c.target) * 100);
  const state = challengeState(c, value, today);
  const total = diffDays(c.startDay, c.endDay) + 1;
  const elapsed = Math.min(total, Math.max(0, diffDays(c.startDay, today) + 1));
  const paceDelta = state === "active" ? value - Math.round((c.target * elapsed) / total) : null;
  return {
    value, target: c.target, percent, barPercent: Math.min(100, percent), remaining: Math.max(0, c.target - value),
    reached: state === "succeeded", state, paceDelta, daysLeft: state === "active" ? total - elapsed + 1 : 0,
  };
}
export type ChallengeProgress = ReturnType<typeof computeChallengeProgress>;

export function formatMetric(metric: string, n: number, dailyMin?: number | null): string {
  switch (metric) {
    case "books": return plural(n, "livre");
    case "minutes": return durationLabel(n * 60);
    case "pages": return plural(n, "page");
    case "chapters": return plural(n, "chapitre");
    case "dayswithmin": return `${plural(n, "jour")}${dailyMin ? ` à ${dailyMin} min` : ""}`;
    case "streak": return plural(n, "jour");
    default: return String(n);
  }
}

/** Texte neutre, jamais de reproche (spec 2.7). */
export function paceText(p: ChallengeProgress, metric: string): string {
  if (p.state === "succeeded") return "Défi réussi";
  if (p.state === "missed") return "Pas cette fois";
  if (p.state === "upcoming") return "Commence bientôt";
  if (p.paceDelta === null || p.paceDelta === 0) return "Dans les temps";
  if (p.paceDelta > 0) return "Un peu en avance";
  return `Encore ${formatMetric(metric, p.remaining)} pour y arriver`;
}

const PERIOD_WORDS: Record<ChallengePeriod, string> = {
  day: "aujourd'hui", week: "cette semaine", month: "ce mois-ci", year: "cette année", custom: "",
};
export function defaultTitle(metric: string, target: number, periodKind: string, dailyMin?: number | null): string {
  const when = PERIOD_WORDS[periodKind as ChallengePeriod] ?? "";
  const what = metric === "minutes" ? (target % 60 === 0 ? `${target / 60} h de lecture` : `${target} min de lecture`)
    : metric === "dayswithmin" ? `${dailyMin} min par jour, ${plural(target, "jour")}`
    : metric === "streak" ? `Série de ${plural(target, "jour")}`
    : formatMetric(metric, target);
  return `${what}${when ? " " + when : ""}`.slice(0, 80);
}

export interface ChallengeDraft {
  title?: string; metric: string; target: number; dailyMin?: number | null; periodKind: string; startDay: string; endDay: string;
}

/** Message d'erreur lisible, ou null si le défi est valide. */
export function validateChallenge(d: ChallengeDraft, today: string, activeCount: number): string | null {
  if (!(METRICS as readonly string[]).includes(d.metric)) return "Type de défi inconnu.";
  if (!["day", "week", "month", "year", "custom"].includes(d.periodKind)) return "Période inconnue.";
  const [min, max] = d.metric === "minutes" && d.periodKind === "day" ? [5, 960] : BOUNDS[d.metric as Metric];
  if (!Number.isInteger(d.target) || d.target < min || d.target > max) return `La cible doit être comprise entre ${min} et ${max}.`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.startDay) || !/^\d{4}-\d{2}-\d{2}$/.test(d.endDay)) return "Dates invalides.";
  if (d.endDay < d.startDay) return "La fin doit suivre le début.";
  const length = diffDays(d.startDay, d.endDay) + 1;
  if (length > 366) return "Un défi dure au plus 366 jours.";
  if (d.periodKind === "custom") {
    if (d.startDay < addDays(today, -1)) return "Un défi ne peut pas commencer dans le passé.";
  } else {
    // Période calendaire (« ce mois-ci »): bornes exactes, en cours ou à venir; la lecture déjà faite compte.
    const r = periodRange(d.periodKind as PeriodKind, d.startDay);
    if (r.start !== d.startDay || r.end !== d.endDay) return "Dates incohérentes avec la période.";
    if (d.endDay < today) return "Cette période est déjà terminée.";
  }
  if (d.metric === "dayswithmin") {
    if (!Number.isInteger(d.dailyMin) || d.dailyMin! < 5 || d.dailyMin! > 600) return "Choisissez entre 5 et 600 minutes par jour.";
    if (d.target > length) return "Plus de jours que la période n'en compte.";
  } else if (d.dailyMin != null) return "Les minutes par jour ne concernent que les défis de régularité.";
  if (d.metric === "streak" && d.target > length) return "La série dépasse la durée du défi.";
  if (d.title !== undefined && (d.title.trim().length < 1 || d.title.length > 80)) return "Le titre fait de 1 à 80 caractères.";
  if (activeCount >= MAX_ACTIVE_CHALLENGES) return "Termine ou archive un défi avant d'en créer un.";
  return null;
}

/** Période d'un défi « de cette semaine / de ce mois… ». */
export function rangeFor(periodKind: ChallengePeriod, today: string, customDays = 14) {
  if (periodKind === "custom") return { startDay: today, endDay: addDays(today, customDays - 1) };
  const { start, end } = periodRange(periodKind, today);
  return { startDay: start, endDay: end };
}

/** « Réessayer »: même défi sur la période suivante (ou la période en cours si la suivante est déjà passée). */
export function retryRange(c: ChallengeLike, today: string) {
  if (c.periodKind === "custom") return rangeFor("custom", today, diffDays(c.startDay, c.endDay) + 1);
  const kind = c.periodKind as PeriodKind;
  const next = periodRange(kind, shiftPeriod(kind, c.startDay, 1));
  return next.end < today ? rangeFor(kind, today) : { startDay: next.start, endDay: next.end };
}

export interface Suggestion extends ChallengeDraft { key: string; title: string; blurb: string }

/** Défis prêts à lancer. Dans les 2 derniers jours de la semaine, la suggestion « semaine » vise la suivante. */
export function suggestions(today: string): Suggestion[] {
  const weekAnchor = weekdayIso(today) >= 6 ? addDays(today, 7) : today;
  const week = periodRange("week", weekAnchor), month = periodRange("month", today);
  const w = { periodKind: "week", startDay: week.start, endDay: week.end };
  const m = { periodKind: "month", startDay: month.start, endDay: month.end };
  return [
    { key: "daily10", title: "10 minutes par jour", blurb: "10 min, 5 jours sur 7", metric: "dayswithmin", target: 5, dailyMin: 10, ...w },
    { key: "week3h", title: "3 heures cette semaine", blurb: "180 minutes de lecture", metric: "minutes", target: 180, ...w },
    { key: "month12h", title: "12 heures ce mois-ci", blurb: "720 minutes de lecture", metric: "minutes", target: 720, ...m },
    { key: "month1book", title: "Un livre ce mois-ci", blurb: "Terminer un livre", metric: "books", target: 1, ...m },
    { key: "streak7", title: "Série de 7 jours", blurb: "7 jours de lecture en 14 jours", metric: "streak", target: 7, periodKind: "custom", ...rangeFor("custom", today, 14) },
    { key: "week100p", title: "100 pages cette semaine", blurb: "Pages notées en fin de séance", metric: "pages", target: 100, ...w },
    { key: "week7ch", title: "Un chapitre par jour", blurb: "7 chapitres dans la semaine", metric: "chapters", target: 7, ...w },
  ];
}
