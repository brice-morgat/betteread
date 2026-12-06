/**
 * Conversion d'un livre connu par titre + auteur (souvent anglais) vers son édition française.
 *
 * Méthode (mesurée dans docs/specs/bibliotheques-decouverte.md, 3.3):
 *  A. pont Wikipédia (liens interlangues) pour obtenir le titre français officiel;
 *  B. Google Books `intitle:"<titre français>" inauthor:"<nom>"`;
 *  C. repli sur le titre inchangé (Fourth Wing, Red Rising…);
 *  D. repli sur une requête libre, accepté seulement avec un indice.
 * Le résultat (trouvé ou non) est mémorisé dans EditionLink; une panne n'écrit jamais rien.
 */
import { db } from "@/lib/db";
import { googleSearchGuarded } from "./aggregate";
import { isNoise } from "./googlebooks";
import { ProviderUnavailableError } from "./http";
import { authorMatches, norm, parseTitle, surname, titleMatches } from "./match";
import type { ProviderBook } from "./types";

export interface FrenchEdition {
  id: string;
  title: string;
  authors: string[];
  isbn13: string;
  coverUrl?: string;
  googleId?: string;
  method: "wikipedia" | "intitle-en" | "free-query" | "already-french";
}

export interface EditionQuery {
  title: string;
  authors: string[];
  /** Identifiant du catalogue, s'il est connu (un `isbn_978-2…` est déjà une édition française). */
  id?: string;
}

/** Étape D: requête libre, acceptée seulement avec un indice. Passer à false si les faux positifs se voient. */
export const ALLOW_FREE_QUERY = true;

const DAY = 86400_000;
export const FOUND_TTL = 180 * DAY;
export const NONE_TTL = 30 * DAY;
const WIKI_BATCH = 16; // 16 titres x 3 variantes = 48, sous la limite de 50 de l'API
const WIKI_TIMEOUT = 6000;
const CONCURRENCY = 2;

// ---------------------------------------------------------------- Clé et détection

/** Même œuvre, quelle que soit l'édition: titre sans tome ni sous-titre + nom de famille du premier auteur. */
export function editionKey(title: string, authors: string[]): string {
  const base = parseTitle(title).title.split(/\s*:\s*/)[0];
  return `${norm(base)}|${surname(authors[0] ?? "")}`;
}

// Mots propres à une langue (ni «de», «a», «on», «son», «or»… qui existent dans les deux).
const FR_ONLY = new Set(
  "le la les un une des du au aux et est dans pour avec sans sur sous chez qui que ses sa mes ton notre nos vos leur leurs cette ces nuit jour amour mort sang roi reine dame homme femme enfants".split(" "),
);
const EN_ONLY = new Set(
  "the of and an to in is with for at by from my your his her our their you it its be this that are was not who what when where how why but".split(" "),
);
const FR_START = /^(l'|d'|j'|qu')/i;

/** Heuristique volontairement prudente: vrai seulement si le titre porte des mots français et aucun mot anglais. */
export function looksFrench(title: string): boolean {
  const words = norm(title.replace(/’/g, "'").replace(/\b[ldjc]'/gi, "$& ")).split(" ").filter(Boolean);
  const fr = words.filter((w) => FR_ONLY.has(w)).length + (FR_START.test(title.replace(/’/g, "'")) ? 1 : 0);
  const en = words.filter((w) => EN_ONLY.has(w)).length;
  return fr > 0 && en === 0;
}

export const isFrenchIsbn = (isbn?: string) => !!isbn && /^(978-?2|979-?10)/.test(isbn);

/** Un identifiant `isbn_978…` ou `isbn_9791 0…` d'une édition francophone. */
const idIsFrench = (id?: string) => !!id?.startsWith("isbn_") && isFrenchIsbn(id.slice(5));

// ---------------------------------------------------------------- Étape A: Wikipédia

const FR_PARENS = /\s*\([^)]*\)\s*$/;

/**
 * Lit la réponse `prop=langlinks` (formatversion 2): pour chaque titre demandé, le titre français de
 * la page atteinte (après normalisation et redirections), sans parenthèse finale «(roman)», «(livre)».
 */
export function parseLanglinks(json: unknown, asked: string[]): Map<string, string | undefined> {
  type Q = {
    normalized?: { from: string; to: string }[];
    redirects?: { from: string; to: string }[];
    pages?: { title?: string; langlinks?: { lang?: string; title?: string; "*"?: string }[] }[];
  };
  const q = (json as { query?: Q } | null)?.query ?? {};
  const norms = new Map((q.normalized ?? []).map((n) => [n.from, n.to]));
  const redirects = new Map((q.redirects ?? []).map((r) => [r.from, r.to]));
  const french = new Map<string, string>();
  for (const p of q.pages ?? []) {
    const link = p.langlinks?.find((l) => l.lang === "fr");
    const t = link?.title ?? link?.["*"];
    if (p.title && t) french.set(p.title, t);
  }
  const out = new Map<string, string | undefined>();
  for (const title of asked) {
    let t = norms.get(title) ?? title;
    t = redirects.get(t) ?? t;
    const fr = french.get(t)?.replace(FR_PARENS, "").trim();
    out.set(title, fr || undefined);
  }
  return out;
}

/** Titre cherché sur Wikipédia: sans tome ni sous-titre, sans le séparateur de l'API. */
const bridgeTitle = (title: string) => parseTitle(title).title.split(/\s*:\s*/)[0].replaceAll("|", " ");

const wikiVariants = (title: string) => [`${title} (novel)`, title, `${title} (book)`];

/** Une requête par lot de 16 titres. Ne lève pas: sans pont, on passe aux repli. Renvoie null en cas d'échec. */
async function wikipediaBridge(titles: string[]): Promise<Map<string, string | undefined> | null> {
  const bridge = new Map<string, string | undefined>();
  const unique = [...new Set(titles)];
  try {
    for (let i = 0; i < unique.length; i += WIKI_BATCH) {
      const chunk = unique.slice(i, i + WIKI_BATCH);
      const asked = chunk.flatMap(wikiVariants);
      const url =
        "https://en.wikipedia.org/w/api.php?action=query&prop=langlinks&lllang=fr&lllimit=500&redirects=1&formatversion=2&format=json" +
        `&titles=${encodeURIComponent(asked.join("|"))}`;
      const res = await fetch(url, {
        signal: AbortSignal.timeout(WIKI_TIMEOUT),
        headers: { Accept: "application/json", "User-Agent": "BetterRead/1.0 (usage privé)" },
        next: { revalidate: 7 * 86400 },
      });
      if (!res.ok) return null;
      const links = parseLanglinks(await res.json(), asked);
      for (const t of chunk) bridge.set(t, wikiVariants(t).map((v) => links.get(v)).find(Boolean));
    }
    return bridge;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- Choix de l'édition

const EXCLUDED = /int[ée]grale|coffret|carnet|r[ée]sum[ée]|e-?book|cahier|box set|bo[iî]te|agenda|guide de lecture/i;

/** Le candidat est-il le livre cherché (et pas un autre tome, une intégrale, un carnet)? */
export function acceptsTitle(wanted: string, candidate: string): boolean {
  if (EXCLUDED.test(candidate) && !EXCLUDED.test(wanted)) return false;
  if (titleMatches(wanted, candidate) || titleMatches(candidate, wanted)) return true;
  const w = norm(parseTitle(wanted).title);
  const c = parseTitle(candidate);
  if ((c.volume ?? 1) !== (parseTitle(wanted).volume ?? 1) || !w) return false;
  // Le titre cherché en tête, suivi seulement de mentions d'édition (jamais d'un autre titre: «L'empereur-dieu de Dune»).
  const rest = norm(c.title).startsWith(`${w} `) || norm(c.title) === w ? norm(c.title).slice(w.length).trim() : null;
  return rest !== null && /^((version|francaise|nouvelle|edition|collector|poche|roman|livre|grand|format|illustree|premiere|partie|saga|1)\s?)*$/.test(rest);
}

/** Édition francophone exploitable: langue fr, ISBN 978-2 / 979-10, pas de bruit. */
const isFrenchEdition = (b: ProviderBook) => b.language === "fr" && isFrenchIsbn(b.isbn13) && !isNoise(b.title);

/** Note d'un candidat déjà retenu: tome 1, titre exact, couverture, description. */
export function scoreEdition(b: ProviderBook, wanted: string): number {
  const p = parseTitle(b.title);
  let score = 0;
  if ((p.volume ?? 1) === 1) score += 50;
  if (norm(p.title) === norm(parseTitle(wanted).title)) score += 30;
  if (b.coverUrl) score += 15;
  if ((b.description?.length ?? 0) >= 100) score += 10;
  return score;
}

/**
 * Meilleur candidat parmi ceux de la recherche. `titles`: formes acceptables du titre.
 * À égalité de note, l'édition la plus récente.
 */
export function pickEdition(
  cands: ProviderBook[],
  titles: string[],
  authors: string[],
  { anyTitle = false }: { anyTitle?: boolean } = {},
): ProviderBook | null {
  const wantedExcluded = titles.some((t) => EXCLUDED.test(t));
  const wantedVolume = parseTitle(titles[0] ?? "").volume ?? 1;
  const kept = cands.filter(
    (b) =>
      isFrenchEdition(b) &&
      (wantedExcluded || !EXCLUDED.test(b.title)) &&
      authorMatches(authors, b.authors) &&
      (parseTitle(b.title).volume ?? 1) === wantedVolume &&
      (anyTitle || titles.some((t) => acceptsTitle(t, b.title))),
  );
  const best = (b: ProviderBook) => Math.max(...titles.map((t) => scoreEdition(b, t)));
  kept.sort((a, b) => best(b) - best(a) || (b.publishedYear ?? 0) - (a.publishedYear ?? 0));
  return kept[0] ?? null;
}

const STOP = new Set(["the", "a", "an", "of", "le", "la", "les", "un", "une", "des", "l", "d"]);
const firstWord = (t: string) => norm(parseTitle(t).title).split(" ").find((w) => w.length >= 4 && !STOP.has(w));

/** Étape D: la description cite le titre anglais, ou les deux titres partagent leur premier mot significatif. */
export function hasHint(b: ProviderBook, englishTitle: string): boolean {
  const en = norm(parseTitle(englishTitle).title);
  if (en && ` ${norm(b.description ?? "")} `.includes(` ${en} `)) return true;
  const w = firstWord(englishTitle);
  return !!w && norm(b.title).split(" ").includes(w);
}

// ---------------------------------------------------------------- Cache EditionLink

interface LinkRow {
  key: string;
  sourceRef?: string | null;
  title: string;
  author: string;
  status: string;
  method: string | null;
  frTitle: string | null;
  frAuthors: string | null;
  frIsbn13: string | null;
  frGoogleId: string | null;
  frCoverUrl: string | null;
  checkedAt: Date;
}

export function linkIsValid(row: Pick<LinkRow, "status" | "checkedAt">, now = Date.now()): boolean {
  const age = now - new Date(row.checkedAt).getTime();
  return age < (row.status === "found" ? FOUND_TTL : NONE_TTL);
}

function fromRow(row: LinkRow): FrenchEdition | null {
  if (row.status !== "found" || !row.frTitle || !row.frIsbn13) return null;
  let authors: string[] = [];
  try {
    const a = JSON.parse(row.frAuthors ?? "[]");
    if (Array.isArray(a)) authors = a.filter((x): x is string => typeof x === "string");
  } catch {
    /* auteurs illisibles: liste vide */
  }
  return {
    id: `isbn_${row.frIsbn13}`,
    title: row.frTitle,
    authors,
    isbn13: row.frIsbn13,
    coverUrl: row.frCoverUrl ?? undefined,
    googleId: row.frGoogleId ?? undefined,
    method: (row.method as FrenchEdition["method"]) ?? "wikipedia",
  };
}

async function readLinks(keys: string[]): Promise<Map<string, LinkRow>> {
  try {
    const rows = (await db.editionLink.findMany({ where: { key: { in: keys } } })) as LinkRow[];
    return new Map(rows.map((r) => [r.key, r]));
  } catch {
    return new Map(); // base indisponible: on convertit sans cache
  }
}

async function writeLink(q: EditionQuery, key: string, found: FrenchEdition | null) {
  const data = {
    title: q.title,
    sourceRef: q.id,
    author: q.authors[0] ?? "",
    status: found ? "found" : "none",
    method: found?.method ?? null,
    frTitle: found?.title ?? null,
    frAuthors: found ? JSON.stringify(found.authors) : null,
    frIsbn13: found?.isbn13 ?? null,
    frGoogleId: found?.googleId ?? null,
    frCoverUrl: found?.coverUrl ?? null,
    checkedAt: new Date(),
  };
  try {
    await db.editionLink.upsert({ where: { key }, create: { key, ...data }, update: data });
  } catch {
    /* le cache est un confort */
  }
}

// ---------------------------------------------------------------- Résolution d'un livre

function toEdition(b: ProviderBook, method: FrenchEdition["method"]): FrenchEdition {
  return {
    id: `isbn_${b.isbn13}`,
    title: b.title,
    authors: b.authors,
    isbn13: b.isbn13!,
    coverUrl: b.coverUrl,
    googleId: b.externalId,
    method,
  };
}

const search = (q: string) => googleSearchGuarded(q, 20, { lang: "fr", revalidate: 7 * 86400 });
const intitle = (title: string, author: string) => `intitle:"${title.replaceAll('"', "")}" inauthor:"${author}"`;

/**
 * Étapes B à D pour un livre. Lève si Google n'a pas pu répondre (panne, quota, budget):
 * l'absence d'édition n'est alors pas établie.
 */
async function lookup(q: EditionQuery, frTitle: string | undefined): Promise<FrenchEdition | null> {
  const author = surname(q.authors[0] ?? "");
  const english = parseTitle(q.title).title;
  const tried = new Set<string>();

  if (frTitle) {
    tried.add(norm(frTitle));
    const hit = pickEdition(await search(intitle(frTitle, author)), [frTitle], q.authors);
    if (hit) return toEdition(hit, "wikipedia");
  }
  if (!tried.has(norm(english))) {
    const hit = pickEdition(await search(intitle(english, author)), [english], q.authors);
    if (hit) return toEdition(hit, "intitle-en");
  }
  if (ALLOW_FREE_QUERY) {
    const cands = await search(`"${english}" ${author}`);
    // Le titre français est inconnu: le garde-fou est l'indice, la langue et l'auteur.
    const hit = pickEdition(
      cands.filter((b) => hasHint(b, english)),
      [english],
      q.authors,
      { anyTitle: true },
    );
    if (hit) return toEdition(hit, "free-query");
  }
  return null;
}

// ---------------------------------------------------------------- API

export interface ConvertReport {
  editions: (FrenchEdition | null)[];
  /** Livres dont la recherche a échoué (panne, quota): leur sort reste inconnu. */
  failed: number;
  /** Des livres n'ont pas été cherchés: la limite de recherches par appel était atteinte. */
  capped: boolean;
}

/**
 * Conversion d'une liste. `onResolved` est appelé dès qu'un livre est réglé (cache, déjà français ou recherché).
 * Ne lève que si TOUTES les recherches ont échoué.
 */
export async function convertEditions(
  items: EditionQuery[],
  onResolved?: (index: number, edition: FrenchEdition | null) => void,
  maxLookups = Infinity,
): Promise<ConvertReport> {
  const editions: (FrenchEdition | null)[] = items.map(() => null);
  const keys = items.map((i) => editionKey(i.title, i.authors));
  const settle = (i: number, e: FrenchEdition | null) => {
    editions[i] = e;
    onResolved?.(i, e);
  };

  const rows = await readLinks([...new Set(keys)]);
  const missingRefs: Promise<unknown>[] = [];
  const pending = new Map<string, number[]>(); // clé -> indices à renseigner
  items.forEach((item, i) => {
    // 1. Déjà français: rien à chercher.
    if (idIsFrench(item.id) || looksFrench(item.title)) {
      return settle(i, {
        id: item.id ?? "",
        title: item.title,
        authors: item.authors,
        isbn13: idIsFrench(item.id) ? item.id!.slice(5) : "",
        method: "already-french",
      });
    }
    // 0. Cache.
    const row = rows.get(keys[i]);
    if (row && linkIsValid(row)) {
      if (row.status === "found" && item.id && !row.sourceRef) {
        missingRefs.push(db.editionLink.updateMany({
          where: { key: keys[i], sourceRef: null }, data: { sourceRef: item.id },
        }).catch(() => undefined));
      }
      return settle(i, fromRow(row));
    }
    pending.set(keys[i], [...(pending.get(keys[i]) ?? []), i]);
  });
  await Promise.all(missingRefs);
  if (!pending.size) return { editions, failed: 0, capped: false };

  const all = [...pending.entries()].map(([key, idx]) => ({ key, idx, q: items[idx[0]] }));
  const todo = all.slice(0, maxLookups);
  const bridge = await wikipediaBridge(todo.map((t) => bridgeTitle(t.q.title)));

  let failed = 0;
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const { key, idx, q } = todo[next++];
      try {
        const base = bridgeTitle(q.title);
        const found = await lookup(q, bridge?.get(base));
        // Sans pont Wikipédia, une absence est moins sûre: on ne la mémorise pas 30 jours.
        if (found || bridge) await writeLink(q, key, found);
        for (const i of idx) settle(i, found);
      } catch {
        failed += idx.length;
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  if (failed === items.length) throw new ProviderUnavailableError();
  return { editions, failed, capped: all.length > todo.length };
}

export async function findFrenchEditions(items: EditionQuery[]): Promise<(FrenchEdition | null)[]> {
  return (await convertEditions(items)).editions;
}

export async function findFrenchEdition(title: string, authors: string[]): Promise<FrenchEdition | null> {
  return (await findFrenchEditions([{ title, authors }]))[0];
}
