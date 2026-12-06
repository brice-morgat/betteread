/** Périodes en clés de jour « YYYY-MM-DD » (Europe/Paris). Les clés se comparent comme des chaînes, sans heure d'été. */
import { GOAL_TIMEZONE } from "../goals";

export type PeriodKind = "day" | "week" | "month" | "year";
export type RankPeriod = "week" | "month" | "year" | "all";

const formats = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
  let f = formats.get(tz);
  if (!f) formats.set(tz, (f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" })));
  return f;
}

export const localDayKey = (date: Date, tz: string = GOAL_TIMEZONE): string => fmt(tz).format(date);

const utc = (day: string) => Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10));
const key = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const addDays = (day: string, n: number): string => key(utc(day) + n * 86_400_000);
export const diffDays = (a: string, b: string): number => Math.round((utc(b) - utc(a)) / 86_400_000);
/** 1 = lundi .. 7 = dimanche. */
export const weekdayIso = (day: string): number => ((new Date(utc(day)).getUTCDay() + 6) % 7) + 1;

/** Premier instant du jour local suivant: gère les jours de 23 h et de 25 h (recherche dichotomique à la seconde). */
export function nextLocalMidnight(date: Date, tz: string = GOAL_TIMEZONE): Date {
  const day = localDayKey(date, tz);
  let lo = Math.floor(+date / 1000), hi = lo + 26 * 3600;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (localDayKey(new Date(mid * 1000), tz) === day) lo = mid + 1;
    else hi = mid;
  }
  return new Date(lo * 1000);
}

/** Répartit une durée sur les jours locaux traversés (somme = durée). */
export function splitByDay(start: Date, durationSec: number, tz: string = GOAL_TIMEZONE): { day: string; seconds: number }[] {
  const out: { day: string; seconds: number }[] = [];
  let cursor = +start;
  const end = cursor + Math.max(0, durationSec) * 1000;
  while (cursor < end) {
    const next = Math.min(end, +nextLocalMidnight(new Date(cursor), tz));
    out.push({ day: localDayKey(new Date(cursor), tz), seconds: Math.round((next - cursor) / 1000) });
    cursor = next;
  }
  return out;
}

/** Semaine ISO: la semaine 1 contient le premier jeudi de l'année. */
export function isoWeek(day: string): { year: number; week: number } {
  const thursday = addDays(day, 4 - weekdayIso(day));
  const year = +thursday.slice(0, 4);
  return { year, week: Math.floor(diffDays(`${year}-01-01`, thursday) / 7) + 1 };
}

function monthEnd(day: string) {
  const y = +day.slice(0, 4), m = +day.slice(5, 7);
  return key(Date.UTC(y, m, 0));
}

/** Bornes INCLUSES de la période qui contient `anchor`. */
export function periodRange(kind: PeriodKind, anchor: string): { start: string; end: string; days: number } {
  let start = anchor, end = anchor;
  if (kind === "week") { start = addDays(anchor, 1 - weekdayIso(anchor)); end = addDays(start, 6); }
  if (kind === "month") { start = anchor.slice(0, 8) + "01"; end = monthEnd(anchor); }
  if (kind === "year") { start = anchor.slice(0, 4) + "-01-01"; end = anchor.slice(0, 4) + "-12-31"; }
  return { start, end, days: diffDays(start, end) + 1 };
}

/** Ancre de la période précédente (-1) ou suivante (+1). */
export function shiftPeriod(kind: PeriodKind, anchor: string, step: number): string {
  if (kind === "day") return addDays(anchor, step);
  if (kind === "week") return addDays(anchor, 7 * step);
  const y = +anchor.slice(0, 4), m = +anchor.slice(5, 7) - 1;
  return kind === "year" ? key(Date.UTC(y + step, 0, 1)) : key(Date.UTC(y, m + step, 1));
}

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const SHORT = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const short = (day: string) => `${+day.slice(8, 10)} ${SHORT[+day.slice(5, 7) - 1]}`;

export function periodLabel(kind: PeriodKind | "all", anchor: string): string {
  if (kind === "all") return "Depuis toujours";
  if (kind === "day") return `${+anchor.slice(8, 10)} ${MONTHS[+anchor.slice(5, 7) - 1]} ${anchor.slice(0, 4)}`;
  if (kind === "year") return anchor.slice(0, 4);
  if (kind === "month") { const m = MONTHS[+anchor.slice(5, 7) - 1]; return `${m[0].toUpperCase()}${m.slice(1)} ${anchor.slice(0, 4)}`; }
  const { start, end } = periodRange("week", anchor);
  return `Semaine ${isoWeek(anchor).week} · ${short(start)} au ${short(end)}`;
}

/** Bornes d'une période de classement (« depuis toujours » = tout). */
export function rankRange(kind: RankPeriod, anchor: string): { start: string; end: string } {
  return kind === "all" ? { start: "2000-01-01", end: "9999-12-31" } : periodRange(kind, anchor);
}
