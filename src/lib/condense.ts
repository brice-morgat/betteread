import { buildRecap, type RecapNote } from "./chapterRecap";
import { chapterTitle } from "./chaptersCore";

/**
 * Condensé des notes en fin de livre, SANS IA (docs/specs/social.md, lot 5, options A à D).
 * Fonctions pures: le résultat est un brouillon inséré dans l'éditeur d'avis, jamais enregistré ni partagé seul.
 * Les marqueurs de spoiler `||…||` sont conservés tels quels.
 */
export interface CondenseNote {
  content: string;
  isQuote: boolean;
  page: number | null;
}

export interface CondenseChapter {
  chapter: number;
  title: string;
  rating: number | null;
  review: string | null;
  notes: CondenseNote[];
}

export interface CondenseInput {
  chapters: CondenseChapter[];
  /** Notes sans chapitre (section « Autres notes »). */
  loose: CondenseNote[];
}

export interface CondenseQuote extends CondenseNote {
  chapter: number | null;
}

export interface Condense {
  perChapter: CondenseChapter[];
  average: number | null;
  best: number | null;
  worst: number | null;
  quotes: CondenseQuote[];
  text: string;
}

/** Assemble l'entrée à partir des notes (regroupées par `buildRecap`), de mes avis de chapitre et des titres. */
export function condenseInputFrom(
  notes: (RecapNote & { chapter: number | null })[],
  chapterReviews: { chapter: number; rating: number | null; content: string }[],
  titles: readonly string[] = [],
): CondenseInput {
  const recap = buildRecap(notes, null, titles);
  const byChapter = new Map<number, CondenseChapter>();
  const get = (chapter: number) => {
    let c = byChapter.get(chapter);
    if (!c) byChapter.set(chapter, (c = { chapter, title: chapterTitle(titles, chapter), rating: null, review: null, notes: [] }));
    return c;
  };
  for (const s of recap.sections) get(s.chapter).notes = s.notes.map(({ content, isQuote, page }) => ({ content, isQuote, page }));
  for (const r of chapterReviews) {
    if (r.rating === null && !r.content.trim()) continue;
    const c = get(r.chapter);
    c.rating = r.rating;
    c.review = r.content.trim() || null;
  }
  const loose = [...notes]
    .filter((n) => n.chapter === null)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map(({ content, isQuote, page }) => ({ content, isQuote, page }));
  return { chapters: [...byChapter.values()], loose };
}

export const hasCondenseMaterial = (input: CondenseInput) =>
  input.loose.length > 0 || input.chapters.some((c) => c.notes.length > 0 || c.rating !== null || !!c.review);

/** Nombre à la française: au plus deux décimales, virgule. */
export const frNumber = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");
const page = (p: number | null) => (p !== null ? ` (p. ${p})` : "");
const quote = (n: CondenseNote) => `« ${n.content} »${page(n.page)}`;

/** Option A: assemblage structuré, déterministe. */
export function buildCondense(input: CondenseInput): Condense {
  const perChapter = [...input.chapters]
    .filter((c) => c.notes.length > 0 || c.rating !== null || !!c.review)
    .sort((a, b) => a.chapter - b.chapter);
  const rated = perChapter.filter((c): c is CondenseChapter & { rating: number } => c.rating !== null);
  const average = rated.length ? Math.round((rated.reduce((s, c) => s + c.rating, 0) / rated.length) * 100) / 100 : null;
  // Égalités: le premier chapitre l'emporte (tri croissant déjà fait).
  const best = rated.reduce<(typeof rated)[number] | null>((m, c) => (!m || c.rating > m.rating ? c : m), null)?.chapter ?? null;
  const worst = rated.reduce<(typeof rated)[number] | null>((m, c) => (!m || c.rating < m.rating ? c : m), null)?.chapter ?? null;
  const quotes: CondenseQuote[] = [
    ...perChapter.flatMap((c) => c.notes.filter((n) => n.isQuote).map((n) => ({ ...n, chapter: c.chapter }))),
    ...input.loose.filter((n) => n.isQuote).map((n) => ({ ...n, chapter: null })),
  ];

  const blocks: string[] = [];
  for (const c of perChapter) {
    const lines = [c.rating !== null ? `${c.title} (${frNumber(c.rating)}/5)` : c.title];
    if (c.review) lines.push(c.review);
    for (const n of c.notes) if (!n.isQuote) lines.push(`- ${n.content}${page(n.page)}`);
    if (lines.length > 1 || c.rating !== null) blocks.push(lines.join("\n"));
  }
  const looseNotes = input.loose.filter((n) => !n.isQuote);
  if (looseNotes.length) blocks.push(["Autres notes", ...looseNotes.map((n) => `- ${n.content}${page(n.page)}`)].join("\n"));
  if (quotes.length) blocks.push(["Citations", ...quotes.map((q) => `- ${quote(q)}`)].join("\n"));
  if (average !== null) {
    const parts = [`Note moyenne de mes chapitres: ${frNumber(average)}/5`];
    if (rated.length > 1) parts.push(`chapitre le mieux noté: ${best}`, `le moins bien noté: ${worst}`);
    blocks.push(parts.join("; "));
  }
  return { perChapter, average, best, worst, quotes, text: blocks.join("\n\n") };
}

/** Option C: moyenne arrondie au quart d'étoile (0,25..5); jamais appliquée sans geste de l'utilisateur. */
export function suggestRating(ratings: readonly (number | null)[]): number | null {
  const list = ratings.filter((r): r is number => typeof r === "number" && Number.isFinite(r));
  if (!list.length) return null;
  const mean = list.reduce((s, r) => s + r, 0) / list.length;
  return Math.min(5, Math.max(0.25, Math.round(mean * 4) / 4));
}

export type Highlight =
  | { kind: "chapter"; chapter: number; text: string }
  | { kind: "quote"; chapter: number | null; text: string; page: number | null }
  | { kind: "note"; chapter: number | null; text: string; page: number | null };

/** Option D: moments forts sans IA: chapitre le mieux noté, citations, puis notes les plus longues. Déterministe. */
export function pickHighlights(input: CondenseInput, max = 5): Highlight[] {
  const c = buildCondense(input);
  const out: Highlight[] = [];
  const best = c.perChapter.find((x) => x.chapter === c.best);
  if (best) out.push({ kind: "chapter", chapter: best.chapter, text: best.review ?? best.title });
  const order = (a: { chapter: number | null; text: string }, b: { chapter: number | null; text: string }) =>
    b.text.length - a.text.length || (a.chapter ?? Infinity) - (b.chapter ?? Infinity) || a.text.localeCompare(b.text);
  const quotes = c.quotes.map((q) => ({ kind: "quote" as const, chapter: q.chapter, text: q.content, page: q.page })).sort(order);
  const notes = [
    ...c.perChapter.flatMap((x) => x.notes.filter((n) => !n.isQuote).map((n) => ({ chapter: x.chapter as number | null, n }))),
    ...input.loose.filter((n) => !n.isQuote).map((n) => ({ chapter: null, n })),
  ]
    .map(({ chapter, n }) => ({ kind: "note" as const, chapter, text: n.content, page: n.page }))
    .sort(order);
  out.push(...quotes, ...notes);
  return out.slice(0, Math.max(0, max));
}

/** Chapitre marquant proposé: le mieux noté, à défaut celui qui a le plus de notes (le premier en cas d'égalité). */
export function defaultChapter(input: CondenseInput): number | null {
  const c = buildCondense(input);
  if (c.best !== null) return c.best;
  let pick: CondenseChapter | null = null;
  for (const x of c.perChapter) if (!pick || x.notes.length > pick.notes.length) pick = x;
  return pick && pick.notes.length > 0 ? pick.chapter : null;
}

export interface TemplateAnswers {
  liked: string;
  disliked: string;
  /** Libellé du chapitre marquant (vide = omis) et ce qu'on en dit. */
  chapter: string;
  chapterWhy: string;
  quote: { content: string; page: number | null } | null;
  recommend: string;
}

/** Option B: gabarit guidé. Ordre fixe, intertitres simples, champs vides omis. */
export function composeFromTemplate(a: TemplateAnswers): string {
  const blocks: string[] = [];
  const add = (title: string, body: string) => {
    if (body.trim()) blocks.push(`${title}\n${body.trim()}`);
  };
  add("Ce que j'ai aimé", a.liked);
  add("Ce que je n'ai pas aimé", a.disliked);
  if (a.chapter.trim()) blocks.push([`Chapitre marquant: ${a.chapter.trim()}`, a.chapterWhy.trim()].filter(Boolean).join("\n"));
  if (a.quote?.content.trim()) blocks.push(`Citation à garder\n${quote({ ...a.quote, isQuote: true })}`);
  add("Je le recommande à", a.recommend);
  return blocks.join("\n\n");
}
