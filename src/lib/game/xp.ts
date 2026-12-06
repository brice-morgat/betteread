/** Barème d'XP versionné (spec gamification 3.2 à 3.4): fonctions pures. */
import { isRecent, type SessionSource } from "./days";

/** Incrémenter à chaque changement de barème: tout se recalcule depuis les sources, rien n'est figé en base. */
export const RULES_VERSION = 1;

export type XpKind = "time" | "pages" | "chapter" | "finish" | "review" | "note" | "challenge" | "badge" | "legacy";

/** Plafonds journaliers (XP) des sources de lecture; leur somme est en plus plafonnée à DAILY_CAP. */
export const KIND_CAPS: Partial<Record<XpKind, number>> = { time: 120, pages: 40, chapter: 50, note: 10 };
export const DAILY_CAP = 200;
/** Plafonds en NOMBRE d'événements par jour. */
export const COUNT_CAPS: Partial<Record<XpKind, number>> = { finish: 3, challenge: 3 };
export const LEGACY_MAX = 300;

export const XP_RULES: { kind: XpKind; label: string; xp: string; cap: string }[] = [
  { kind: "time", label: "Temps de lecture (minuteur ou saisie de moins de 7 jours)", xp: "1 XP par minute", cap: "120 XP par jour" },
  { kind: "time", label: "Temps estimé depuis les pages", xp: "1 XP pour 2 minutes", cap: "compris dans les 120 XP" },
  { kind: "pages", label: "Pages nouvelles d'un livre", xp: "1 XP pour 5 pages", cap: "40 XP par jour" },
  { kind: "chapter", label: "Chapitre lu (une fois par chapitre)", xp: "5 XP", cap: "50 XP par jour" },
  { kind: "finish", label: "Livre terminé dans l'appli", xp: "50 XP + 1 XP par 10 pages (50 max)", cap: "3 livres par jour" },
  { kind: "review", label: "Avis d'au moins 140 caractères", xp: "10 XP", cap: "1 par livre" },
  { kind: "note", label: "Note de lecture d'au moins 20 caractères", xp: "2 XP", cap: "10 XP par jour" },
  { kind: "challenge", label: "Défi réussi", xp: "25 XP (30 entre amis)", cap: "3 défis par jour" },
  { kind: "badge", label: "Badge obtenu", xp: "10, 25 ou 50 XP", cap: "sans plafond" },
  { kind: "legacy", label: "Bienvenue: livres déjà lus", xp: "5 XP par livre", cap: "300 XP une fois" },
];

export interface XpEvent {
  kind: XpKind; refKey: string; localDay: string; at: number; rawXp: number; xp: number; label: string;
}

/** XP cumulé pour atteindre le niveau n. */
export function cumXp(n: number): number {
  const k = Math.max(0, Math.floor(n) - 1);
  return 40 * k * k + 60 * k;
}

export function levelFromXp(xp: number): number {
  let n = 1;
  while (n < 100_000 && cumXp(n + 1) <= xp) n++;
  return n;
}

export const TITLES: { from: number; code: string; title: string }[] = [
  { from: 1, code: "feuilleteur", title: "Feuilleteur" },
  { from: 5, code: "marque-page", title: "Marque-page" },
  { from: 10, code: "rat", title: "Rat de bibliothèque" },
  { from: 15, code: "bibliophile", title: "Bibliophile" },
  { from: 20, code: "erudit", title: "Érudit" },
  { from: 30, code: "maitre", title: "Maître des chapitres" },
  { from: 40, code: "archiviste", title: "Archiviste" },
  { from: 50, code: "grand-biblio", title: "Grand Bibliothécaire" },
  { from: 60, code: "boss", title: "Boss des livres" },
];

export const titleForLevel = (level: number): string => [...TITLES].reverse().find((t) => level >= t.from)!.title;

export function levelInfo(totalXp: number) {
  const level = levelFromXp(totalXp);
  const floor = cumXp(level), next = cumXp(level + 1);
  return {
    totalXp, level, title: titleForLevel(level), nextLevelXp: next, toNext: next - totalXp,
    percent: Math.floor(((totalXp - floor) / (next - floor)) * 100),
  };
}

/** XP de temps d'une séance (avant plafond partagé du jour, mais jamais plus que le plafond d'un jour). */
export function sessionXp(s: Pick<SessionSource, "durationSec" | "source" | "startedAt" | "createdAt">, tz?: string): number {
  if (s.durationSec < 60 || !isRecent(s, tz)) return 0;
  const minutes = Math.floor(s.durationSec / 60);
  return Math.min(KIND_CAPS.time!, s.source === "estimate" ? Math.floor(minutes / 2) : minutes);
}

/** Pages au-dessus du plus haut point déjà crédité pour le livre. */
export function newPagesBeyond(startPage: number | null | undefined, endPage: number | null | undefined, highWater: number): number {
  if (startPage == null || endPage == null || startPage > endPage) return 0;
  return Math.max(0, endPage - Math.max(startPage, highWater));
}

export const finishXp = (pageCount: number | null) => 50 + Math.min(50, Math.floor((pageCount ?? 0) / 10));

/**
 * Applique les plafonds jour par jour, dans l'ordre chronologique (puis par clé): l'ordre d'arrivée ne compte pas.
 * Les doublons de clé sont ignorés (idempotence).
 */
export function applyDailyCaps(events: Omit<XpEvent, "xp">[]): XpEvent[] {
  const seen = new Set<string>();
  const sorted = [...events]
    .sort((a, b) => a.localDay.localeCompare(b.localDay) || a.at - b.at || a.refKey.localeCompare(b.refKey))
    .filter((e) => (seen.has(e.refKey) ? false : (seen.add(e.refKey), true)));
  const out: XpEvent[] = [];
  let day = "", perKind = new Map<XpKind, number>(), counts = new Map<XpKind, number>(), shared = 0;
  for (const e of sorted) {
    if (e.localDay !== day) { day = e.localDay; perKind = new Map(); counts = new Map(); shared = 0; }
    let xp = Math.max(0, e.rawXp);
    const kindCap = KIND_CAPS[e.kind];
    if (kindCap !== undefined) {
      const used = perKind.get(e.kind) ?? 0;
      xp = Math.max(0, Math.min(xp, kindCap - used, DAILY_CAP - shared));
      perKind.set(e.kind, used + xp);
      shared += xp;
    }
    const countCap = COUNT_CAPS[e.kind];
    if (countCap !== undefined) {
      const n = (counts.get(e.kind) ?? 0) + 1;
      counts.set(e.kind, n);
      if (n > countCap) xp = 0;
    }
    out.push({ ...e, xp });
  }
  return out;
}
