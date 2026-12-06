/** Tropes: normalisation, détection sur une fiche, recherche dans le catalogue. Fonctions pures (pas de réseau, pas de base). */
import { TROPES, type Trope } from "../data/tropes";

export type TropeLang = "fr" | "all";
export type TropeSource = "text" | "subject" | "seed";
export interface TropeMatch {
  slug: string;
  source: TropeSource;
}

export const MAX_DETECTED_TROPES = 6;

/** Minuscules, sans accents, apostrophes et tirets typographiques unifiés, espaces simples. */
export function norm(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/œ/gi, "oe")
    .replace(/æ/gi, "ae")
    .replace(/[’‘`´]/g, "'")
    .replace(/[‐‑‒–—]/g, "-")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Clé de comparaison pour la saisie: comme `norm`, tirets et barres en espaces, sans parenthèses. */
export function looseKey(s: string): string {
  return norm(s)
    .replace(/\([^)]*\)/g, " ")
    .replace(/[-/]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const BY_SLUG = new Map<string, Trope>(TROPES.map((t) => [t.slug, t]));

export function getTrope(slug: string): Trope | undefined {
  return BY_SLUG.get(slug);
}

export function isTropeSlug(slug: string): boolean {
  return BY_SLUG.has(slug);
}

/** Libellé selon la langue (`fr` en mode Français, sinon l'anglais). Slug inconnu: renvoyé tel quel. */
export function tropeLabel(slug: string, lang: TropeLang = "fr"): string {
  const t = BY_SLUG.get(slug);
  return t ? (lang === "fr" ? t.fr : t.en) : slug;
}

/** Lien vers la recherche existante (en attendant les rangées par trope). */
export function tropeHref(slug: string, lang: TropeLang = "fr"): string {
  return `/?q=${encodeURIComponent(tropeLabel(slug, lang))}`;
}

/** Toutes les formes acceptées en saisie pour un trope (clés `looseKey`). */
export function tropeKeys(t: Trope): string[] {
  const keys = [t.fr, norm(t.fr).replace(/\s*\([^)]*\)/g, ""), t.en, t.slug, ...(t.aliases ?? [])].map(looseKey);
  return [...new Set(keys.filter(Boolean))];
}

const KEY_TO_SLUG = new Map<string, string>();
for (const t of TROPES) for (const k of tropeKeys(t)) if (!KEY_TO_SLUG.has(k)) KEY_TO_SLUG.set(k, t.slug);

/** Trope dont un libellé (fr, en, slug, alias) égale la saisie, sans casse, accents ni tirets. « romance » seul: aucun. */
export function matchTrope(q: string): Trope | undefined {
  const slug = KEY_TO_SLUG.get(looseKey(q));
  return slug ? BY_SLUG.get(slug) : undefined;
}

/** Sujet Open Library (ou genre) qui est en réalité un trope: renvoie le trope. */
export function subjectToTrope(subject: string): Trope | undefined {
  const k = looseKey(subject);
  const viaKey = KEY_TO_SLUG.get(k);
  if (viaKey) return BY_SLUG.get(viaKey);
  return TROPES.find((t) => t.olSubject && looseKey(t.olSubject) === k);
}

/** Sujet Open Library converti en français quand c'est un trope du catalogue; sinon inchangé. */
export function subjectToFrench(subject: string): string {
  return subjectToTrope(subject)?.fr ?? subject;
}

/** Genres sans ceux qui sont des tropes (affichés à part, pas deux fois). */
export function withoutTropeGenres(genres: readonly string[] | undefined): string[] | undefined {
  if (!genres) return undefined;
  const rest = genres.filter((g) => !subjectToTrope(g));
  return rest.length ? rest : undefined;
}

/** Filtre le catalogue pour le sélecteur: vide = tout; sinon sur libellés, alias et slug (sans accents). */
export function searchTropes(query: string, lang: TropeLang = "fr"): Trope[] {
  const q = looseKey(query);
  const list = q ? TROPES.filter((t) => tropeKeys(t).some((k) => k.includes(q))) : [...TROPES];
  const label = (t: Trope) => looseKey(lang === "fr" ? t.fr : t.en);
  return list.sort((a, b) => label(a).localeCompare(label(b), "fr"));
}

// ---------------------------------------------------------------- Graines

const surname = (author: string) => {
  const words = norm(author).replace(/\./g, " ").split(" ").filter(Boolean);
  return words[words.length - 1] ?? "";
};

/** Titre sans sous-titre ni mention de tome, comparé sans casse ni accent. */
function baseTitle(title: string): string {
  return norm(title)
    .replace(/\([^)]*\)/g, " ")
    .split(/\s*[:–-]\s+/)[0]!
    .replace(/\b(?:tome|t\.?|vol\.?|volume|book|livre)\s*\d+\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const SEEDS = new Map<string, Set<string>>();
for (const t of TROPES) {
  for (const [title, author] of t.seeds ?? []) {
    const key = `${baseTitle(title)}|${surname(author)}`;
    if (!SEEDS.has(key)) SEEDS.set(key, new Set());
    SEEDS.get(key)!.add(t.slug);
  }
}

/** Tropes dont ce livre est une graine (titre + nom de famille du premier auteur). */
export function seedTropes(title: string, authors: readonly string[] | undefined): string[] {
  if (!title || !authors?.length) return [];
  return [...(SEEDS.get(`${baseTitle(title)}|${surname(authors[0]!)}`) ?? [])];
}

// ---------------------------------------------------------------- Détection

/** Négation simple juste avant le motif: « pas de », « sans », « no », « not a »… */
const NEGATION = /(?:^|[\s,;:(])(?:pas|sans|jamais|aucun|aucune|ni|non|no|not|never|without|n'est pas|isn't|nothing like)(?: (?:de|d'|un|une|le|la|du|des|a|an|any|the|of|vraiment|really))* ?$/;

function countMatches(text: string, patterns: readonly RegExp[]): number {
  let n = 0;
  for (const p of patterns) {
    const re = new RegExp(p.source, p.flags.includes("g") ? p.flags : `${p.flags}g`);
    for (const m of text.matchAll(re)) {
      const before = text.slice(Math.max(0, m.index - 25), m.index);
      if (!NEGATION.test(before)) n++;
    }
  }
  return n;
}

const hasRomanceClue = (keys: readonly string[]) => keys.some((k) => /\bromance|\bromantasy|\bromantique/.test(k));

export interface DetectInput {
  title?: string;
  authors?: readonly string[];
  description?: string;
  genres?: readonly string[];
  /** Sujets Open Library bruts (en plus des genres). */
  subjects?: readonly string[];
}

const PRIORITY: Record<TropeSource, number> = { seed: 3, subject: 2, text: 1 };

/**
 * Tropes d'une fiche, 6 au plus: `seed` (livre connu), `subject` (sujet/genre égal au sujet du trope),
 * `text` (motif dans titre + description). Un motif faible ne compte qu'avec un second indice
 * (genre « romance » ou au moins 2 occurrences). Aucune requête réseau.
 */
export function detectTropes(input: DetectInput): TropeMatch[] {
  const found = new Map<string, TropeSource>();
  const set = (slug: string, source: TropeSource) => {
    const cur = found.get(slug);
    if (!cur || PRIORITY[source] > PRIORITY[cur]) found.set(slug, source);
  };

  for (const slug of seedTropes(input.title ?? "", input.authors)) set(slug, "seed");

  const labels = [...(input.genres ?? []), ...(input.subjects ?? [])];
  for (const s of labels) {
    const t = subjectToTrope(s);
    if (t) set(t.slug, "subject");
  }

  const text = norm(`${input.title ?? ""}. ${input.description ?? ""}`);
  if (text.length > 2) {
    const clue = hasRomanceClue(labels.map(norm));
    for (const t of TROPES) {
      if (countMatches(text, t.patterns) > 0) set(t.slug, "text");
      else if (t.weakPatterns?.length) {
        const n = countMatches(text, t.weakPatterns);
        if (n >= 2 || (n === 1 && clue)) set(t.slug, "text");
      }
    }
  }

  const order = new Map(TROPES.map((t, i) => [t.slug, i]));
  return [...found]
    .map(([slug, source]) => ({ slug, source }))
    .sort((a, b) => PRIORITY[b.source] - PRIORITY[a.source] || order.get(a.slug)! - order.get(b.slug)!)
    .slice(0, MAX_DETECTED_TROPES);
}
