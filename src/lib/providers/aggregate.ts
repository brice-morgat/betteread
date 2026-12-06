import { googleBooks } from "./googlebooks";
import { mergeGenres } from "./genres";
import { HttpError,ProviderUnavailableError } from "./http";
import { authorMatches, norm, parseTitle, surname, titleMatches } from "./match";
import { lookupOpenLibrary, openLibrary, searchFrench } from "./openlibrary";
import { consumeGoogleBudget } from "./quota";
import type { BookProvider, MergedBook, ProviderBook, ProviderId } from "./types";

/** Fournisseurs actifs. Hardcover et Goodreads s'ajouteront ici (phases 5 et 6). */
export const providers: BookProvider[] = [googleBooks, openLibrary];

// Ordre de priorité par champ: le premier fournisseur qui a la donnée gagne.
const COVER_PRIORITY: ProviderId[] = ["googlebooks", "openlibrary", "hardcover", "goodreads"];
const TEXT_PRIORITY: ProviderId[] = ["googlebooks", "hardcover", "openlibrary", "goodreads"];

const titleKey = (b: ProviderBook) =>
  `${norm(b.title.split(/[:(]/)[0])}|${norm(b.authors[0]?.split(" ").pop() ?? "")}`;

const prefix: Record<string, string> = { openlibrary: "ol", googlebooks: "gb" };

function pick<T>(
  sources: Partial<Record<ProviderId, ProviderBook>>,
  order: ProviderId[],
  get: (b: ProviderBook) => T | undefined,
): T | undefined {
  for (const p of order) {
    const v = sources[p] && get(sources[p]!);
    if (v) return v;
  }
  return undefined;
}

function build(group: ProviderBook[]): MergedBook {
  const sources: MergedBook["sources"] = {};
  for (const b of group) sources[b.provider] ??= b;
  const isbn13 = pick(sources, TEXT_PRIORITY, (b) => b.isbn13);
  const first = group[0];
  const genres = mergeGenres(TEXT_PRIORITY.map((p) => sources[p]?.genres));
  const ratings: MergedBook["ratings"] = {};
  for (const [p, b] of Object.entries(sources) as [ProviderId, ProviderBook][]) {
    if (b.rating) ratings[p] = { rating: b.rating, count: b.ratingsCount };
  }
  return {
    id: isbn13 ? `isbn_${isbn13}` : `${prefix[first.provider]}_${first.externalId}`,
    title: pick(sources, TEXT_PRIORITY, (b) => b.title) ?? first.title,
    authors: pick(sources, TEXT_PRIORITY, (b) => (b.authors.length ? b.authors : undefined)) ?? [],
    isbn13,
    coverUrl: pick(sources, COVER_PRIORITY, (b) => b.coverUrl),
    description: pick(sources, TEXT_PRIORITY, (b) => b.description),
    pageCount: pick(sources, TEXT_PRIORITY, (b) => b.pageCount),
    publishedYear: pick(sources, TEXT_PRIORITY, (b) => b.publishedYear),
    genres: genres.length ? genres : undefined,
    ratings,
    sources,
  };
}

/** Fusion pure (testable): regroupe par ISBN ou, à défaut, par titre + nom d'auteur. */
export function mergeBooks(lists: ProviderBook[][]): MergedBook[] {
  // Intercalage pour garder la pertinence de chaque source.
  const interleaved: ProviderBook[] = [];
  const max = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < max; i++) for (const l of lists) if (l[i]) interleaved.push(l[i]);

  const groups: ProviderBook[][] = [];
  const byIsbn = new Map<string, ProviderBook[]>();
  const byTitle = new Map<string, ProviderBook[]>();

  for (const b of interleaved) {
    const g =
      (b.isbn13 && byIsbn.get(b.isbn13)) ||
      byTitle.get(titleKey(b)) ||
      undefined;
    // Un même fournisseur ne s'ajoute pas deux fois au même groupe (éditions multiples).
    if (g && !g.some((x) => x.provider === b.provider)) {
      g.push(b);
      if (b.isbn13) byIsbn.set(b.isbn13, g);
      continue;
    }
    if (g) continue; // doublon du même fournisseur: ignoré
    const ng = [b];
    groups.push(ng);
    byTitle.set(titleKey(b), ng);
    if (b.isbn13) byIsbn.set(b.isbn13, ng);
  }
  return groups.map(build);
}

export interface SearchPage {
  results: MergedBook[];
  hasMore: boolean;
  /** Aucun fournisseur n'a répondu: à distinguer d'une recherche sans résultat. */
  unavailable: boolean;
}

/** Interroge tous les fournisseurs; la panne de l'un n'empêche pas les autres. */
export async function searchBooks(
  query: string,
  { lang, page = 1, limit = 24 }: { lang?: "fr"; page?: number; limit?: number } = {},
): Promise<SearchPage> {
  // En français, Open Library renvoie surtout des titres anglais: on ne l'interroge
  // pas pour la liste, il sert seulement à enrichir la fiche (notes) via l'ISBN.
  const active = lang === "fr" ? providers.filter((p) => p.id !== "openlibrary") : providers;
  const offset = (page - 1) * limit;
  let results = await Promise.allSettled(active.map((p) => p.search(query, limit, { lang, offset })));
  // Google filtre le bruit en route: une page à moitié pleine laisse espérer une suite.
  let fullPage = active.map((p) => (p.id === "openlibrary" ? limit : limit / 2));
  // Sauf si Google Books ne répond pas: on se limite alors aux éditions françaises d'Open Library.
  if (lang === "fr" && results.every((r) => r.status === "rejected")) {
    results = await Promise.allSettled([searchFrench(query, limit, offset)]);
    fullPage = [limit];
  }
  const lists = results.map((r) => (r.status === "fulfilled" ? r.value : []));
  return {
    results: withCoversFirst(mergeBooks(lists)),
    hasMore: lists.some((l, i) => l.length >= fullPage[i]),
    unavailable: results.every((r) => r.status === "rejected"),
  };
}

/** Tri stable: les livres avec couverture d'abord (affichage visuel), sans changer la pertinence. */
export function withCoversFirst<T extends { coverUrl?: string }>(books: T[]): T[] {
  return [...books.filter((b) => b.coverUrl), ...books.filter((b) => !b.coverUrl)];
}

/** Après plusieurs échecs d'affilée, on cesse d'appeler le fournisseur pendant un moment. */
class Breaker {
  private failures = 0;
  private until = 0;
  get open() {
    return Date.now() < this.until;
  }
  trip(ms = 2 * 60_000) {
    this.failures = 0;
    this.until = Date.now() + ms;
  }
  success() {
    this.failures = 0;
  }
  failure() {
    if (++this.failures >= 5) this.trip();
  }
}

const googleBreaker = new Breaker();
const openLibraryBreaker = new Breaker();

/** Panne (réseau, délai, serveur, quota), à distinguer du refus d'une requête précise. */
const isOutage = (e: unknown) => !(e instanceof HttpError) || e.status >= 500 || [403, 429].includes(e.status);

// Une page d'accueil rapproche des dizaines de titres: on ménage Open Library.
const MAX_PARALLEL = 3;
let running = 0;
const waiting: (() => void)[] = [];
export async function throttled<T>(task: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((go) => waiting.push(go));
  else running++;
  try {
    return await task();
  } finally {
    const next = waiting.shift();
    if (next) next(); // la place passe au suivant
    else running--;
  }
}

/** Appel soumis à la limite de parallélisme et au disjoncteur de son fournisseur. */
function guarded<T>(breaker: Breaker, call: () => Promise<T>): Promise<T> {
  return throttled(async () => {
    // Vérifié une fois la place obtenue: les appels en file renoncent aussi.
    if (breaker.open) throw new ProviderUnavailableError();
    try {
      const result = await call();
      breaker.success();
      return result;
    } catch (e) {
      if (isOutage(e)) breaker.failure();
      throw e;
    }
  });
}

/**
 * Retrouve un livre précis (titre + auteurs) pour obtenir un identifiant ouvrable (isbn_/gb_/ol_).
 * Google Books d'abord, Open Library en secours. Renvoie null si le livre est inconnu,
 * lève ProviderUnavailableError si on n'a pas pu le vérifier.
 */
export async function resolveBook(
  title: string,
  authors: string[],
  { lang, requireCover = true }: { lang?: "fr"; requireCover?: boolean } = {},
): Promise<MergedBook | null> {
  const wanted = parseTitle(title).title;
  const accept = (b: ProviderBook, titles: string[]) =>
    (!requireCover || !!b.coverUrl) &&
    authorMatches(authors, b.authors) &&
    titles.some((t) => titleMatches(title, t));
  let failed = false;

  // Budget journalier épuisé: comme un fournisseur en panne, on ne conclut pas que le livre n'existe pas.
  if (!googleBreaker.open && !consumeGoogleBudget()) failed = true;
  if (!failed && !googleBreaker.open) {
    try {
      const cands = await guarded(googleBreaker, () =>
        googleBooks.search(`intitle:"${wanted}" inauthor:"${authors[0] ?? ""}"`, 8, {
          lang,
          revalidate: 7 * 86400,
        }),
      );
      const hit = cands.find((c) => accept(c, [c.title]));
      if (hit) return mergeBooks([[hit]])[0];
    } catch (e) {
      failed = true;
      // Quota épuisé: inutile d'attendre d'autres refus.
      if (e instanceof HttpError && (e.status === 429 || e.status === 403)) googleBreaker.trip(10 * 60_000);
    }
  }

  try {
    const short = wanted.split(":")[0].trim();
    const queries = [
      // Le premier auteur cité est parfois le traducteur: on essaie aussi le suivant.
      ...authors.slice(0, 2).map((a) => ({ title: short, author: surname(a) })),
      // Sans les articles élidés («l'», «d'»), que la recherche libre d'Open Library gère mal.
      { q: `${short.replace(/[cdjlmnst]['’]/gi, "")} ${surname(authors[0] ?? "")}`.trim() },
    ];
    for (const query of queries) {
      const hits = await guarded(openLibraryBreaker, () => lookupOpenLibrary(query, lang));
      const hit = hits.find((h) => accept(h.book, h.titles));
      if (hit) return mergeBooks([[hit.book]])[0];
    }
  } catch {
    throw new ProviderUnavailableError();
  }
  // Open Library a répondu sans trouver: Google, en panne, l'aurait peut-être connu.
  if (failed || googleBreaker.open) throw new ProviderUnavailableError();
  return null;
}

/**
 * Recherche Google Books soumise au disjoncteur, à la file et au budget journalier (conversion en français).
 * Lève ProviderUnavailableError si le disjoncteur est ouvert ou le budget épuisé.
 */
export async function googleSearchGuarded(...args: Parameters<typeof googleBooks.search>) {
  if (googleBreaker.open || !consumeGoogleBudget()) throw new ProviderUnavailableError();
  try {
    return await guarded(googleBreaker, () => googleBooks.search(...args));
  } catch (e) {
    if (e instanceof HttpError && (e.status === 429 || e.status === 403)) googleBreaker.trip(10 * 60_000);
    throw e;
  }
}

/** Résout un titre de la sélection manuelle (accueil en français). */
export function resolveCurated(title: string, author: string): Promise<MergedBook | null> {
  return resolveBook(title, [author], { lang: "fr" });
}

/** Réponse qui ne changera pas en réessayant: l'identifiant demandé n'existe pas ou est invalide. */
const isPermanent = (e: unknown) => e instanceof HttpError && [400, 404, 410, 422].includes(e.status);

async function fetchOne(id: string): Promise<ProviderBook | null> {
  const [kind, ...rest] = id.split("_");
  const ref = rest.join("_");
  if (kind === "ol") return openLibrary.getBook(ref);
  if (kind === "gb") return googleBooks.getBook(ref);
  if (kind === "isbn") {
    const results = await Promise.allSettled([
      googleBooks.findByIsbn!(ref),
      openLibrary.findByIsbn!(ref),
    ]);
    for (const r of results) if (r.status === "fulfilled" && r.value) return r.value;
    // Rien trouvé, mais un fournisseur n'a pas répondu: on ne peut pas conclure que le livre n'existe pas.
    const failed = results.find((r) => r.status === "rejected" && !isPermanent(r.reason));
    if (failed?.status === "rejected") throw failed.reason;
  }
  return null;
}

/** Fiche détaillée: part d'une source, puis complète avec les autres. */
export async function getBookById(id: string): Promise<MergedBook | null> {
  const seed = await fetchOne(id).catch((e) => {
    if (isPermanent(e)) return null;
    throw new ProviderUnavailableError();
  });
  if (!seed) return null;
  const found: ProviderBook[] = [seed];

  await Promise.allSettled(
    providers
      .filter((p) => p.id !== seed.provider)
      .map(async (p) => {
        let match: ProviderBook | null = null;
        if (seed.isbn13 && p.findByIsbn) match = await p.findByIsbn(seed.isbn13);
        if (!match || titleKey(match) !== titleKey(seed)) {
          const cands = await p.search(`${seed.title} ${seed.authors[0] ?? ""}`.trim(), 5);
          match = cands.find((c) => titleKey(c) === titleKey(seed)) ?? null;
        }
        if (match) {
          // Le détail complet (ex. description Open Library) vient de getBook.
          const full = await p.getBook(match.externalId).catch(() => null);
          found.push(full ?? match);
        }
      }),
  );
  return mergeBooks(found.map((b) => [b]))[0] ?? null;
}
