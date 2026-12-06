/**
 * Registre d'XP reconstruit à la volée depuis les sources (séances, chapitres, livres lus, avis, notes, défis).
 * Aucune table d'événements: le même appel donne toujours le même registre (idempotent, recalculable).
 */
import { BADGES, badgeTimeline } from "./badges";
import { buildDays, creditedPages, isRecent, type GameSources } from "./days";
import { localDayKey } from "./periods";
import { LEGACY_MAX, applyDailyCaps, finishXp, levelInfo, newPagesBeyond, sessionXp, type XpEvent } from "./xp";
import { durationLabel } from "../readingTime";

export function buildLedger(src: GameSources, today: string, tz?: string) {
  const days = buildDays(src, tz);
  const raw: Omit<XpEvent, "xp">[] = [];
  const push = (e: Omit<XpEvent, "xp" | "localDay"> & { localDay?: string }, date: Date) =>
    raw.push({ ...e, localDay: e.localDay ?? localDayKey(date, tz) });

  const highWater = new Map<string, number>();
  for (const s of [...src.sessions].sort((a, b) => +a.startedAt - +b.startedAt || a.id.localeCompare(b.id))) {
    push({ kind: "time", refKey: `session:${s.id}`, at: +s.startedAt, rawXp: sessionXp(s, tz), label: `Séance de ${durationLabel(s.durationSec)}` }, s.startedAt);
    if (!s.bookId || s.startPage == null || s.endPage == null) continue;
    const hw = highWater.get(s.bookId) ?? 0;
    const pages = Math.min(newPagesBeyond(s.startPage, s.endPage, hw), creditedPages(s));
    highWater.set(s.bookId, Math.max(hw, s.endPage));
    if (pages > 0 && isRecent(s, tz))
      push({ kind: "pages", refKey: `pages:${s.id}`, at: +s.startedAt + 1, rawXp: Math.floor(pages / 5), label: `${pages} pages nouvelles` }, s.startedAt);
  }
  for (const c of src.chapters)
    push({ kind: "chapter", refKey: `chapter:${c.bookId}:${c.chapter}`, at: +c.readAt, rawXp: 5, label: `Chapitre ${c.chapter} lu` }, c.readAt);
  let legacy = 0, legacyAt: Date | null = null;
  for (const f of src.finished) {
    if (f.inApp && f.finishedAt) push({ kind: "finish", refKey: `finish:${f.bookId}`, at: +f.finishedAt, rawXp: finishXp(f.pageCount), label: "Livre terminé" }, f.finishedAt);
    else { legacy++; if (!legacyAt || f.addedAt < legacyAt) legacyAt = f.addedAt; }
  }
  if (legacy && legacyAt) push({ kind: "legacy", refKey: "legacy:v1", at: +legacyAt, rawXp: Math.min(LEGACY_MAX, legacy * 5), label: "Bienvenue: bibliothèque déjà lue" }, legacyAt);
  for (const r of src.reviews)
    if (r.length >= 140) push({ kind: "review", refKey: `review:${r.bookId}`, at: +r.createdAt, rawXp: 10, label: "Avis publié" }, r.createdAt);
  for (const n of src.notes)
    if (n.length >= 20) push({ kind: "note", refKey: `note:${n.id}`, at: +n.createdAt, rawXp: 2, label: "Note de lecture" }, n.createdAt);
  for (const c of src.challenges)
    push({ kind: "challenge", refKey: `challenge:${c.id}`, at: +c.doneAt, rawXp: c.friends ? 30 : 25, label: "Défi réussi" }, c.doneAt);

  const timeline = badgeTimeline(src, today, days, tz);
  for (const { code, day } of timeline.earned) {
    const b = BADGES.find((x) => x.code === code)!;
    raw.push({ kind: "badge", refKey: `badge:${code}`, localDay: day, at: Date.parse(day + "T23:59:59Z"), rawXp: b.xp, label: `Badge « ${b.name} »` });
  }
  const events = applyDailyCaps(raw.filter((e) => e.localDay <= today));
  const totalXp = events.reduce((sum, e) => sum + e.xp, 0);
  return { days, events, totalXp, level: levelInfo(totalXp), ...timeline };
}

export type Ledger = ReturnType<typeof buildLedger>;

export const xpBetween = (events: XpEvent[], start: string, end: string) =>
  events.reduce((sum, e) => sum + (e.localDay >= start && e.localDay <= end ? e.xp : 0), 0);
