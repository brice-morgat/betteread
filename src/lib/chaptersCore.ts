/**
 * Chapitres: constantes, types et calculs purs. Aucun accès base: ce module est importable côté navigateur
 * (schémas zod, composants). L'accès base est dans chapters.ts, qui le réexporte.
 */
export const MAX_CHAPTERS = 200;
export const MAX_TITLE_LENGTH = 80;

export interface ChapterStateDTO {
  /** Nombre de chapitres de l'exemplaire de l'utilisateur, null = pas défini. */
  total: number | null;
  /** Titres personnalisés, longueur `total` (index 0 = chapitre 1); chaîne vide = titre par défaut. */
  titles: string[];
  /** Numéros de chapitres lus, triés (peut dépasser `total` après une réduction). */
  read: number[];
  /** Nombre de notes par numéro de chapitre (peut dépasser `total`). */
  noteCounts: Record<number, number>;
}

export const EMPTY_CHAPTERS: ChapterStateDTO = { total: null, titles: [], read: [], noteCounts: {} };

/** Nettoie un titre: espaces normalisés, au plus MAX_TITLE_LENGTH caractères. */
export function cleanTitle(t: unknown): string {
  return typeof t === "string" ? t.replace(/\s+/g, " ").trim().slice(0, MAX_TITLE_LENGTH).trim() : "";
}

/**
 * Titres stockés (JSON texte ou tableau) -> tableau normalisé. Valeur invalide -> aucun titre.
 * `limit` tronque (affichage 1..N); sans `limit`, tout est gardé (jusqu'à MAX_CHAPTERS).
 */
export function parseTitles(raw: unknown, limit: number = MAX_CHAPTERS): string[] {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  return value.slice(0, Math.max(0, Math.min(limit, MAX_CHAPTERS))).map(cleanTitle);
}

/** Texte à stocker: JSON sans les vides de fin, ou null s'il n'y a aucun titre. */
export function serializeTitles(titles: string[]): string | null {
  const clean = titles.slice(0, MAX_CHAPTERS).map(cleanTitle);
  while (clean.length > 0 && clean[clean.length - 1] === "") clean.pop();
  return clean.length === 0 ? null : JSON.stringify(clean);
}

/** Titres de 1..total, complétés de chaînes vides. */
export function titlesForTotal(raw: unknown, total: number | null): string[] {
  if (total === null) return [];
  const t = parseTitles(raw, total);
  return Array.from({ length: total }, (_, i) => t[i] ?? "");
}

/** Titre du chapitre n (1-based): le titre personnalisé, sinon «Chapitre n». */
export function chapterTitle(titles: readonly string[] | undefined, n: number): string {
  const t = titles?.[n - 1];
  return typeof t === "string" && t.trim() !== "" ? t.trim() : `Chapitre ${n}`;
}

/** Vrai si le chapitre a un titre personnalisé. */
export function hasCustomTitle(titles: readonly string[] | undefined, n: number): boolean {
  return (titles?.[n - 1] ?? "").trim() !== "";
}

/**
 * «Ajouter plusieurs chapitres»: un nombre ajoute autant de chapitres sans titre; sinon chaque ligne est un titre
 * qui remplace les titres à partir du chapitre 1 (les chapitres suivants déjà présents sont gardés).
 * Résultat plafonné à MAX_CHAPTERS.
 */
export function applyBulk(draft: readonly string[], text: string): string[] {
  const input = text.trim();
  if (input === "") return [...draft];
  if (/^\d+$/.test(input)) {
    const add = Math.min(Number(input), MAX_CHAPTERS);
    return [...draft, ...Array.from({ length: add }, () => "")].slice(0, MAX_CHAPTERS);
  }
  const lines = input.split("\n").map(cleanTitle);
  const out = [...draft];
  lines.slice(0, MAX_CHAPTERS).forEach((l, i) => {
    out[i] = l;
  });
  return out.slice(0, MAX_CHAPTERS);
}

/** Libellé accessible d'une ligne de chapitre: «Prologue, non lu, 2 notes». */
export function rowLabel(title: string, read: boolean, noteCount: number, unread: number): string {
  return [
    title,
    read ? "lu" : "non lu",
    ...(noteCount > 0 ? [`${noteCount} note${noteCount > 1 ? "s" : ""}`] : []),
    ...(unread > 0 ? [`${unread} message${unread > 1 ? "s" : ""} non lu${unread > 1 ? "s" : ""}`] : []),
  ].join(", ");
}

export const isValidTotal = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= MAX_CHAPTERS;

/** Pourcentage de chapitres lus (entier 0..100). */
export function chapterPercent(readCount: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((readCount / total) * 100)));
}

/** Nombre de chapitres lus parmi 1..total (ceux au-delà ne comptent pas). */
export function visibleReadCount(read: number[], total: number): number {
  return new Set(read.filter((c) => Number.isInteger(c) && c >= 1 && c <= total)).size;
}

/** Nouveau pourcentage à appliquer à la progression, seulement s'il est supérieur au courant (ne fait que monter). */
export function progressFromChapters(current: number, readCount: number, total: number): number | null {
  const derived = chapterPercent(readCount, total);
  return derived > current ? derived : null;
}

/** Premier chapitre non lu dans 1..total, ou null si tout est lu. */
export function nextUnread(read: number[], total: number): number | null {
  const seen = new Set(read);
  for (let c = 1; c <= total; c++) if (!seen.has(c)) return c;
  return null;
}

/** Un chapitre non lu situé après le premier non lu est fermé (pas de chapitre à venir: évite de se faire gâcher). */
export function isLocked(read: number[], total: number, chapter: number): boolean {
  if (read.includes(chapter)) return false;
  const next = nextUnread(read, total);
  return next !== null && chapter > next;
}

/** Chapitres à montrer sur une carte compacte: au plus `max`, à partir du premier non lu. */
export function compactWindow(read: number[], total: number, max = 8): { chapters: number[]; hasMore: boolean } {
  const start = nextUnread(read, total);
  if (start === null) return { chapters: [], hasMore: false };
  const end = Math.min(total, start + max - 1);
  return { chapters: Array.from({ length: end - start + 1 }, (_, i) => start + i), hasMore: end < total };
}
