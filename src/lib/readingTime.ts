import { GOAL_TIMEZONE } from "./goals";

const dayFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: GOAL_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" });
export const dayKey = (date: Date) => dayFormat.format(date);
export function shiftDay(day: string, count: number) {
  const date = new Date(day + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}
export type Period = "day" | "week" | "month";
export function periodBounds(day: string, period: Period) {
  const date = new Date(day + "T12:00:00Z");
  if (period === "day") return { start: day, end: day };
  if (period === "month") {
    date.setUTCMonth(date.getUTCMonth() + 1, 0);
    return { start: day.slice(0, 8) + "01", end: dayKey(date) };
  }
  const start = shiftDay(day, -(date.getUTCDay() + 6) % 7);
  return { start, end: shiftDay(start, 6) };
}
type Interval = { startedAt: Date; durationSec: number };
const MAX_DAILY_SECONDS = 16 * 3600;
export function trimOverlap(candidate: Interval, existing: Interval[]): Interval | null {
  let cursor = candidate.startedAt.getTime();
  const end = cursor + candidate.durationSec * 1000;
  let bestStart = cursor, bestLength = 0;
  for (const row of [...existing].sort((a,b) => +a.startedAt - +b.startedAt)) {
    const start = +row.startedAt;
    if (start >= end) break;
    if (start - cursor > bestLength) { bestStart = cursor; bestLength = start - cursor; }
    cursor = Math.max(cursor, start + row.durationSec * 1000);
  }
  if (end - cursor > bestLength) { bestStart = cursor; bestLength = end - cursor; }
  return bestLength >= 60000 ? { startedAt: new Date(bestStart), durationSec: Math.floor(bestLength / 1000) } : null;
}
// Une séance dure au plus quatre heures et peut traverser un seul minuit parisien.
export function splitDays(row: Interval) {
  const start = +row.startedAt, day = dayKey(row.startedAt);
  const end = start + row.durationSec * 1000;
  if (day === dayKey(new Date(end - 1))) return [{ day, seconds: row.durationSec }];
  let lo = 0, hi = row.durationSec;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (dayKey(new Date(start + mid * 1000)) === day) lo = mid + 1;
    else hi = mid;
  }
  return [{ day, seconds: lo }, { day: shiftDay(day, 1), seconds: row.durationSec - lo }];
}
export function dailyTotals(rows: (Interval & { source: string; createdAt: Date })[]) {
  const days = new Map<string, { seconds: number; timer: number; manual: number; xp: number }>();
  for (const row of rows) {
    const recent = +row.createdAt - +row.startedAt <= 7 * 86400000;
    for (const { day, seconds } of splitDays(row)) {
      const total = days.get(day) ?? { seconds: 0, timer: 0, manual: 0, xp: 0 };
      total.seconds = Math.min(MAX_DAILY_SECONDS, total.seconds + seconds);
      if (recent) {
        if (row.source === "timer") total.timer += seconds;
        if (row.source === "manual") total.manual = Math.min(10800, total.manual + seconds);
        total.xp = Math.min(120, total.xp + Math.floor(seconds / (row.source === "estimate" ? 120 : 60)));
      }
      days.set(day, total);
    }
  }
  return days;
}

export function readingBreakdown(
  rows: (Interval & { bookId: string | null; book: { title: string } | null })[],
  range: { start: string; end: string },
) {
  const countedByDay = new Map<string, number>();
  const countedByBook = new Map<string | null, { bookId: string | null; title: string; seconds: number }>();
  for (const row of rows) {
    let secondsInRange = 0;
    for (const { day, seconds } of splitDays(row)) {
      if (day < range.start || day > range.end) continue;
      const alreadyCounted = countedByDay.get(day) ?? 0;
      const counted = Math.min(seconds, MAX_DAILY_SECONDS - alreadyCounted);
      countedByDay.set(day, alreadyCounted + counted);
      secondsInRange += counted;
    }
    if (secondsInRange === 0) continue;
    const bookId = row.bookId;
    const entry = countedByBook.get(bookId) ?? { bookId, title: row.book?.title ?? "Lecture libre", seconds: 0 };
    entry.seconds += secondsInRange;
    countedByBook.set(bookId, entry);
  }
  return [...countedByBook.values()].sort((a, b) => b.seconds - a.seconds || a.title.localeCompare(b.title, "fr"));
}

export function levelFromXp(xp: number) {
  let level = 1;
  while (40 * level ** 2 + 60 * level <= xp) level++;
  return level;
}
export function durationLabel(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return minutes >= 60 ? Math.floor(minutes / 60) + " h " + String(minutes % 60).padStart(2, "0") : minutes + " min";
}
