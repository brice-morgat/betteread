/** Les 21 badges (spec 3.5): conditions pures sur des compteurs, datés par rejeu chronologique des sources. */
import { buildDays, isReadingDay, type DayAgg, type GameSources } from "./days";
import { isoWeek, localDayKey } from "./periods";
import { computeStreak } from "./streak";

export interface BadgeCounters {
  sessions: number; seconds: number; longTimer: number; bestStreak: number; books: number; chapters: number;
  reviews: number; notes: number; challenges: number; friendsChallenges: number; dailyGoalWeek: number; genres: number;
}
export const emptyCounters = (): BadgeCounters =>
  ({ sessions: 0, seconds: 0, longTimer: 0, bestStreak: 0, books: 0, chapters: 0, reviews: 0, notes: 0, challenges: 0, friendsChallenges: 0, dailyGoalWeek: 0, genres: 0 });

export interface BadgeDef {
  code: string; name: string; condition: string; xp: number; counter: keyof BadgeCounters; target: number;
  /** Format de la progression (« 12 h / 50 h »). */
  unit?: "hours";
  /** Faux tant que la donnée source n'existe pas (genres non stockés, R6): affiché « bientôt », jamais attribué. */
  available?: false;
}

const H = 3600;
export const BADGES: BadgeDef[] = [
  { code: "first-session", name: "Première page", condition: "Enregistrer une séance", xp: 10, counter: "sessions", target: 1 },
  { code: "time-10h", name: "Dix heures", condition: "10 h de lecture cumulées", xp: 10, counter: "seconds", target: 10 * H, unit: "hours" },
  { code: "time-50h", name: "Cinquante heures", condition: "50 h de lecture cumulées", xp: 25, counter: "seconds", target: 50 * H, unit: "hours" },
  { code: "time-100h", name: "Centenaire", condition: "100 h de lecture cumulées", xp: 25, counter: "seconds", target: 100 * H, unit: "hours" },
  { code: "time-500h", name: "Gouffre de papier", condition: "500 h de lecture cumulées", xp: 50, counter: "seconds", target: 500 * H, unit: "hours" },
  { code: "long-session", name: "Longue séance", condition: "Une séance de 2 h au minuteur", xp: 10, counter: "longTimer", target: 1 },
  { code: "streak-7", name: "Sept jours", condition: "Série de 7 jours de lecture", xp: 25, counter: "bestStreak", target: 7 },
  { code: "streak-30", name: "Trente jours", condition: "Série de 30 jours de lecture", xp: 50, counter: "bestStreak", target: 30 },
  { code: "streak-100", name: "Cent jours", condition: "Série de 100 jours de lecture", xp: 50, counter: "bestStreak", target: 100 },
  { code: "first-book", name: "Premier livre", condition: "Terminer un livre", xp: 10, counter: "books", target: 1 },
  { code: "books-10", name: "Dix livres", condition: "10 livres lus", xp: 25, counter: "books", target: 10 },
  { code: "books-50", name: "Cinquante livres", condition: "50 livres lus", xp: 25, counter: "books", target: 50 },
  { code: "books-100", name: "Cent livres", condition: "100 livres lus", xp: 50, counter: "books", target: 100 },
  { code: "chapters-100", name: "Cent chapitres", condition: "100 chapitres lus", xp: 25, counter: "chapters", target: 100 },
  { code: "first-review", name: "Critique", condition: "Un avis d'au moins 140 caractères", xp: 10, counter: "reviews", target: 1 },
  { code: "reviews-10", name: "Plume", condition: "10 avis d'au moins 140 caractères", xp: 25, counter: "reviews", target: 10 },
  { code: "first-note", name: "Marginalia", condition: "Une note de lecture", xp: 10, counter: "notes", target: 1 },
  { code: "genres-3", name: "Explorateur", condition: "3 genres différents parmi les livres lus", xp: 25, counter: "genres", target: 3, available: false },
  { code: "challenge-1", name: "Défi relevé", condition: "Réussir un défi", xp: 10, counter: "challenges", target: 1 },
  { code: "friends-challenge", name: "Esprit d'équipe", condition: "Réussir un défi entre amis", xp: 25, counter: "friendsChallenges", target: 1 },
  { code: "daily-goal-7", name: "Régularité", condition: "Objectif du jour atteint 7 jours dans une même semaine", xp: 25, counter: "dailyGoalWeek", target: 7 },
];

/** Badges obtenus par ces compteurs, hors `already`. */
export function evaluateBadges(c: BadgeCounters, already: Iterable<string> = []): string[] {
  const owned = new Set(already);
  return BADGES.filter((b) => b.available !== false && !owned.has(b.code) && c[b.counter] >= b.target).map((b) => b.code);
}

export function badgeProgress(b: BadgeDef, c: BadgeCounters): string {
  const v = Math.min(c[b.counter], b.target);
  return b.unit === "hours" ? `${Math.floor(v / H)} h / ${b.target / H} h` : `${v}/${b.target}`;
}

/**
 * Rejoue les sources jour par jour: compteurs finaux + jour d'obtention de chaque badge.
 * Déterministe: mêmes sources, mêmes dates.
 */
export function badgeTimeline(src: GameSources, today: string, days?: Map<string, DayAgg>, tz?: string) {
  const agg = days ?? buildDays(src, tz);
  const inc = new Map<string, Partial<BadgeCounters>>();
  const add = (day: string, k: keyof BadgeCounters, n = 1) => {
    if (day > today) return;
    const e = inc.get(day) ?? {};
    e[k] = (e[k] ?? 0) + n;
    inc.set(day, e);
  };
  for (const d of agg.values()) { add(d.day, "seconds", d.seconds); add(d.day, "chapters", d.chapters); }
  for (const s of src.sessions) {
    const day = localDayKey(s.startedAt, tz);
    add(day, "sessions");
    if (s.source === "timer" && s.durationSec >= 2 * H) add(day, "longTimer");
  }
  for (const f of src.finished) add(localDayKey(f.finishedAt ?? f.addedAt, tz), "books");
  for (const r of src.reviews) if (r.length >= 140) add(localDayKey(r.createdAt, tz), "reviews");
  for (const n of src.notes) add(localDayKey(n.createdAt, tz), "notes");
  for (const c of src.challenges) {
    const day = localDayKey(c.doneAt, tz);
    add(day, "challenges");
    if (c.friends) add(day, "friendsChallenges");
  }
  const runs = new Map<string, number>();
  const readDays = [...agg.values()].filter(isReadingDay).map((d) => d.day);
  const streak = computeStreak(readDays, today, (day, run) => runs.set(day, run));
  const goal = src.dailyGoalMin ? src.dailyGoalMin * 60 : null;
  const weekHits = new Map<string, number>();
  const counters = emptyCounters();
  const earned: { code: string; day: string }[] = [];
  const allDays = [...new Set([...inc.keys(), ...runs.keys(), ...agg.keys()])].filter((d) => d <= today).sort();
  for (const day of allDays) {
    for (const [k, n] of Object.entries(inc.get(day) ?? {})) counters[k as keyof BadgeCounters] += n!;
    counters.bestStreak = Math.max(counters.bestStreak, runs.get(day) ?? 0);
    const d = agg.get(day);
    if (goal && d && d.seconds >= goal) {
      const w = isoWeek(day), key = `${w.year}-${w.week}`;
      const n = (weekHits.get(key) ?? 0) + 1;
      weekHits.set(key, n);
      counters.dailyGoalWeek = Math.max(counters.dailyGoalWeek, n);
    }
    for (const code of evaluateBadges(counters, earned.map((e) => e.code))) earned.push({ code, day });
  }
  return { counters, earned, streak };
}
