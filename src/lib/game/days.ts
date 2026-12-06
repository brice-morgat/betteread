/** Agrégats par jour local, recalculés à la volée depuis les sources (équivalent non stocké de « ReadingDay »). */
import { localDayKey, splitByDay } from "./periods";

export const MAX_DAY_SECONDS = 16 * 3600;
export const MAX_RANK_DAY_SECONDS = 12 * 3600;
export const MAX_MANUAL_RANK_DAY_SECONDS = 3 * 3600;
export const MAX_PAST_DAYS_FOR_XP = 7;
export const MAX_PAGES_PER_MIN = 3;
export const STREAK_MIN_SECONDS = 300;

export interface SessionSource {
  id: string; bookId: string | null; startedAt: Date; durationSec: number; source: string;
  createdAt: Date; startPage?: number | null; endPage?: number | null; pages?: number | null;
}
export interface FinishSource { bookId: string; finishedAt: Date; pageCount: number | null; inApp: boolean }
export interface GameSources {
  sessions: SessionSource[];
  chapters: { bookId: string; chapter: number; readAt: Date }[];
  /** Livres de l'étagère « lu » (finishedAt null = non daté: compte pour les badges, pas pour les périodes). */
  finished: (Omit<FinishSource, "finishedAt"> & { finishedAt: Date | null; addedAt: Date })[];
  reviews: { bookId: string; length: number; createdAt: Date }[];
  notes: { id: string; length: number; createdAt: Date }[];
  /** Défis réussis par l'utilisateur (date figée). */
  challenges: { id: string; doneAt: Date; friends: boolean }[];
  dailyGoalMin: number | null;
}

export interface DayAgg {
  day: string; seconds: number; estimateSeconds: number; rankSeconds: number; pages: number;
  chapters: number; booksFinished: number; rankBooks: number; sessions: number;
}

export const emptyDay = (day: string): DayAgg =>
  ({ day, seconds: 0, estimateSeconds: 0, rankSeconds: 0, pages: 0, chapters: 0, booksFinished: 0, rankBooks: 0, sessions: 0 });

/** Pages déclarées plafonnées à 3 pages/minute (+2). */
export function creditedPages(s: Pick<SessionSource, "durationSec" | "startPage" | "endPage" | "pages">): number {
  const declared = s.pages ?? (s.startPage != null && s.endPage != null ? s.endPage - s.startPage : null);
  if (declared == null || declared <= 0) return 0;
  return Math.min(declared, Math.ceil((s.durationSec / 60) * MAX_PAGES_PER_MIN) + 2);
}

/** Saisie « récente »: au plus 7 jours entre le jour de la séance et son enregistrement. */
export const isRecent = (s: Pick<SessionSource, "startedAt" | "createdAt">, tz?: string) =>
  diffKeys(localDayKey(s.startedAt, tz), localDayKey(s.createdAt, tz)) <= MAX_PAST_DAYS_FOR_XP;
const diffKeys = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** Construit les jours (non triés) à partir des sources. Déterministe: les séances sont rejouées par début croissant. */
export function buildDays(src: Pick<GameSources, "sessions" | "chapters" | "finished">, tz?: string): Map<string, DayAgg> {
  const days = new Map<string, DayAgg>();
  const at = (day: string) => { let d = days.get(day); if (!d) days.set(day, (d = emptyDay(day))); return d; };
  const manual = new Map<string, number>();
  const sessions = [...src.sessions].sort((a, b) => +a.startedAt - +b.startedAt || a.id.localeCompare(b.id));
  for (const s of sessions) {
    const recent = isRecent(s, tz);
    const first = at(localDayKey(s.startedAt, tz));
    first.sessions++;
    if (s.bookId) first.pages += creditedPages(s);
    for (const { day, seconds } of splitByDay(s.startedAt, s.durationSec, tz)) {
      const d = at(day);
      const added = Math.min(seconds, MAX_DAY_SECONDS - d.seconds);
      d.seconds += added;
      if (s.source === "estimate") d.estimateSeconds += added;
      let rank = 0;
      if (s.source === "timer" && recent) rank = seconds;
      if (s.source === "manual" && recent) {
        const used = manual.get(day) ?? 0;
        rank = Math.min(seconds, MAX_MANUAL_RANK_DAY_SECONDS - used);
        manual.set(day, used + rank);
      }
      d.rankSeconds = Math.min(MAX_RANK_DAY_SECONDS, d.rankSeconds + rank);
    }
  }
  for (const c of src.chapters) at(localDayKey(c.readAt, tz)).chapters++;
  for (const f of src.finished) {
    if (!f.finishedAt) continue;
    const d = at(localDayKey(f.finishedAt, tz));
    d.booksFinished++;
    if (f.inApp) d.rankBooks++;
  }
  return days;
}

/** Jour de lecture pour les séries: 5 min, 5 pages, un chapitre ou un livre terminé. */
export const isReadingDay = (d: DayAgg) => d.seconds >= STREAK_MIN_SECONDS || d.pages >= 5 || d.chapters > 0 || d.booksFinished > 0;

export function sumDays(days: Iterable<DayAgg>, start: string, end: string) {
  const t = { ...emptyDay(start), day: `${start}..${end}`, activeDays: 0 };
  for (const d of days) {
    if (d.day < start || d.day > end) continue;
    t.seconds += d.seconds; t.estimateSeconds += d.estimateSeconds; t.rankSeconds += d.rankSeconds; t.pages += d.pages;
    t.chapters += d.chapters; t.booksFinished += d.booksFinished; t.rankBooks += d.rankBooks; t.sessions += d.sessions;
    if (d.seconds > 0) t.activeDays++;
  }
  return t;
}
