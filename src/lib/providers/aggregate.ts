import { googleBooks } from "./googlebooks";
import { openLibrary } from "./openlibrary";
import type { BookProvider, MergedBook, ProviderBook, ProviderId } from "./types";

/** Fournisseurs actifs. Hardcover et Goodreads s'ajouteront ici (phases 5 et 6). */
export const providers: BookProvider[] = [googleBooks, openLibrary];

// Ordre de priorité par champ: le premier fournisseur qui a la donnée gagne.
const COVER_PRIORITY: ProviderId[] = ["googlebooks", "openlibrary", "hardcover", "goodreads"];
const TEXT_PRIORITY: ProviderId[] = ["googlebooks", "hardcover", "openlibrary", "goodreads"];

const norm = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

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

/** Interroge tous les fournisseurs; la panne de l'un n'empêche pas les autres. */
export async function searchBooks(
  query: string,
  limit = 20,
  lang?: "fr",
): Promise<MergedBook[]> {
  // En français, Open Library renvoie surtout des titres anglais: on ne l'interroge
  // pas pour la liste, il sert seulement à enrichir la fiche (notes) via l'ISBN.
  const active = lang === "fr" ? providers.filter((p) => p.id !== "openlibrary") : providers;
  const results = await Promise.allSettled(active.map((p) => p.search(query, limit, { lang })));
  const lists = results.map((r) => (r.status === "fulfilled" ? r.value : []));
  return withCoversFirst(mergeBooks(lists));
}

/** Tri stable: les livres avec couverture d'abord (affichage visuel), sans changer la pertinence. */
export function withCoversFirst<T extends { coverUrl?: string }>(books: T[]): T[] {
  return [...books.filter((b) => b.coverUrl), ...books.filter((b) => !b.coverUrl)];
}

/** Résout un livre précis (titre + auteur) en français. Cache long: sert aux rangées de sélection. */
export async function resolveCurated(title: string, author: string): Promise<MergedBook | null> {
  const cands = await googleBooks.search(`intitle:"${title}" inauthor:"${author}"`, 8, {
    lang: "fr",
    revalidate: 7 * 86400,
  });
  const want = norm(title);
  const hit = cands.find((c) => c.coverUrl && norm(c.title).startsWith(want));
  return hit ? mergeBooks([[hit]])[0] : null;
}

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
  }
  return null;
}

/** Fiche détaillée: part d'une source, puis complète avec les autres. */
export async function getBookById(id: string): Promise<MergedBook | null> {
  const seed = await fetchOne(id).catch(() => null);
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
