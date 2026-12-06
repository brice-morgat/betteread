/**
 * Classements pour l'accueil: ventes Apple Books en France, dernières parutions Google Books,
 * sorties populaires du mois selon Goodreads. Aucune de ces sources ne donne d'identifiant
 * exploitable: chaque titre est rapproché d'un catalogue (isbn_/gb_/ol_) avant d'être affiché.
 * Aucune donnée personnelle n'est envoyée.
 */
import { parse } from "node-html-parser";
import type { CuratedRow } from "@/data/curated";
import { mergeBooks, resolveBook, resolveCurated, withCoversFirst } from "./aggregate";
import { isNoise, newestFrench } from "./googlebooks";
import { getJson, getText } from "./http";
import { cachedList, resolveList, type Publish } from "./lastKnown";
import { norm, parseTitle } from "./match";

export interface ChartItem {
  id: string;
  originalId?: string;
  title: string;
  authors: string[];
  coverUrl?: string;
  releaseDate?: string; // AAAA-MM-JJ
}

export interface ChartEntry {
  title: string;
  authors: string[];
  coverUrl?: string;
  releaseDate?: string;
  genres?: string[];
}

const ROW_SIZE = 20;
const RECENT_DAYS = 120;
const DAY = 86400_000;

// ---------------------------------------------------------------- Apple Books

// Vérifié: 10, 25 et 50 répondent; 100 expire et 200 renvoie une erreur 500.
const APPLE = (n: 25 | 50) => `https://rss.marketingtools.apple.com/api/v2/fr/books/top-paid/${n}/books.json`;

export function parseAppleFeed(json: unknown): ChartEntry[] {
  const results = (json as { feed?: { results?: unknown } } | null)?.feed?.results;
  if (!Array.isArray(results)) return [];
  return results.flatMap((r: Record<string, unknown>) => {
    const title = typeof r?.name === "string" ? r.name.trim() : "";
    const artist = typeof r?.artistName === "string" ? r.artistName : "";
    const authors = artist.split(/\s*[,&]\s*/).filter(Boolean);
    if (!title || !authors.length || isNoise(title)) return [];
    const art = typeof r.artworkUrl100 === "string" ? r.artworkUrl100 : undefined;
    return [
      {
        title,
        authors,
        genres: Array.isArray(r.genres)
          ? r.genres.flatMap((genre) => typeof genre?.name === "string" && genre.name !== "Livres" ? [genre.name] : [])
          : undefined,
        coverUrl: art?.replace(/\/\d+x\d+bb\./, "/300x450bb."),
        releaseDate: typeof r.releaseDate === "string" ? r.releaseDate.slice(0, 10) : undefined,
      },
    ];
  });
}

async function appleChart(): Promise<ChartEntry[]> {
  let last: unknown;
  // Le flux renvoie parfois un 504: un second essai, plus court, suffit en général.
  for (const n of [50, 25] as const) {
    try {
      const entries = parseAppleFeed(await getJson(APPLE(n), 3 * 3600));
      if (entries.length) return entries;
    } catch (e) {
      last = e;
    }
  }
  throw last ?? new Error("Flux Apple Books vide");
}

// ---------------------------------------------------------------- Rapprochement

/** Garde l'ordre du classement; les titres introuvables dans les catalogues sont écartés. */
export async function resolveEntries(entries: ChartEntry[], lang?: "fr", publish?: Publish<ChartItem>) {
  const { items, degraded } = await resolveList(
    entries,
    async (e): Promise<ChartItem | null> => {
      const book = await resolveBook(e.title, e.authors, { lang, requireCover: false });
      return (
        book && {
          id: book.id,
          // Le titre et la couverture du classement sont ceux de l'édition qui se vend aujourd'hui.
          title: e.title,
          authors: e.authors,
          coverUrl: e.coverUrl ?? book.coverUrl,
          releaseDate: e.releaseDate,
        }
      );
    },
    publish && ((ready) => publish(uniqueBooks(ready))),
  );
  return { items: uniqueBooks(items), degraded };
}

export function uniqueBooks(items: ChartItem[]): ChartItem[] {
  const seen = new Set<string>();
  return items.filter((i) => {
    const { title, volume } = parseTitle(i.title);
    const keys = [i.id, `${norm(title)}#${volume ?? 1}`];
    if (keys.some((k) => seen.has(k))) return false;
    keys.forEach((k) => seen.add(k));
    return true;
  });
}

const appleResolved = () =>
  cachedList<ChartItem>("apple-fr", async (publish) => resolveEntries(await appleChart(), "fr", publish));

export async function popularFrance(): Promise<ChartItem[]> {
  return (await appleResolved()).slice(0, ROW_SIZE);
}

// ---------------------------------------------------------------- Nouveautés

export function isRecent(date: string | undefined, now = Date.now(), days = RECENT_DAYS): boolean {
  const t = date ? Date.parse(date) : NaN;
  // Les précommandes (date future) ne sont pas des parutions.
  return t <= now && now - t <= days * DAY;
}

const googleRecent = () =>
  cachedList<ChartItem>("google-romans-recents-fr", async () => {
    const volumes = await newestFrench();
    const items = volumes
      // Une date réduite à l'année, une absence d'ISBN ou de couverture signalent presque toujours du bruit.
      .filter(
        ({ book, publishedDate }) =>
          publishedDate.length === 10 && book.isbn13 && book.coverUrl && book.authors.length,
      )
      .map(({ book, publishedDate }) => {
        const [m] = mergeBooks([[book]]);
        return {
          id: m.id,
          title: m.title,
          authors: m.authors,
          coverUrl: m.coverUrl,
          releaseDate: publishedDate,
        };
      });
    return { items };
  });

/** Parutions récentes: d'abord celles qui se vendent (Apple), complétées par Google Books. */
export async function recentFrance(now = Date.now()): Promise<ChartItem[]> {
  const [apple, google] = await Promise.all([appleResolved(), googleRecent()]);
  const items = [...apple, ...google].filter((i) => isRecent(i.releaseDate, now));
  return uniqueBooks(items).slice(0, ROW_SIZE);
}

// ---------------------------------------------------------------- Sélection manuelle

/** Rangée choisie à la main (data/curated.ts): chaque titre est rapproché d'un catalogue. */
export function curatedList(row: CuratedRow): Promise<ChartItem[]> {
  return cachedList<ChartItem>(
    `curated-${norm(row.title).replaceAll(" ", "-")}`,
    (publish) =>
      resolveList(
        row.books,
        async ([title, author]): Promise<ChartItem | null> => {
          const b = await resolveCurated(title, author);
          return b && { id: b.id, title: b.title, authors: b.authors, coverUrl: b.coverUrl };
        },
        publish,
      ),
    { ttl: 7 * DAY },
  );
}

// ---------------------------------------------------------------- Goodreads

/**
 * Page «popular by date»: les données sont dans le JSON __NEXT_DATA__ de la page (15 livres).
 * Format non officiel: au moindre écart, on renvoie une liste vide plutôt que du contenu faux.
 */
export function parseGoodreadsPopular(html: string): ChartEntry[] {
  type Ref = { __ref?: string };
  type Node = {
    title?: unknown;
    name?: unknown;
    imageUrl?: unknown;
    primaryContributorEdge?: { node?: Ref };
  };
  try {
    const script = parse(html).querySelector("script#__NEXT_DATA__");
    const state = JSON.parse(script?.rawText ?? "").props.pageProps.apolloState as Record<string, Node>;
    const root = state.ROOT_QUERY as Record<string, unknown>;
    const key = Object.keys(root).find((k) => k.startsWith("getTopList("));
    const { edges } = root[key!] as { edges: { node?: Ref }[] };
    return edges.flatMap((edge) => {
      const book = state[edge.node?.__ref ?? ""];
      const author = state[book?.primaryContributorEdge?.node?.__ref ?? ""]?.name;
      if (typeof book?.title !== "string" || typeof author !== "string") return [];
      const cover = typeof book.imageUrl === "string" ? book.imageUrl : undefined;
      return [{ title: book.title, authors: [author], coverUrl: cover?.replace(/\.jpg$/, "._SX300_.jpg") }];
    });
  } catch {
    return [];
  }
}

async function goodreadsMonth(now: Date): Promise<ChartEntry[]> {
  // En tout début de mois la page peut être vide: on regarde alors le mois précédent.
  for (const back of [0, 1]) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
    const url = `https://www.goodreads.com/book/popular_by_date/${d.getUTCFullYear()}/${d.getUTCMonth() + 1}`;
    const entries = parseGoodreadsPopular(await getText(url, 6 * 3600));
    if (entries.length) return entries;
  }
  return [];
}

export async function popularThisMonth(now = new Date()): Promise<ChartItem[]> {
  const items = await cachedList<ChartItem>("goodreads-month", async (publish) =>
    resolveEntries(await goodreadsMonth(now), undefined, publish),
  );
  return withCoversFirst(items);
}
