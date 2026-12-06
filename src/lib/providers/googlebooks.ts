import { genresFromCategories } from "./genres";
import { consumeGoogleBudget } from "./quota";
import { getJson, HttpError, toIsbn13, yearOf } from "./http";
import type { BookProvider, ProviderBook } from "./types";

const BASE = "https://www.googleapis.com/books/v1/volumes";

// Sans clé, le quota anonyme (partagé) est souvent épuisé: GOOGLE_BOOKS_API_KEY est recommandée.
const withKey = (url: string) =>
  process.env.GOOGLE_BOOKS_API_KEY
    ? `${url}${url.includes("?") ? "&" : "?"}key=${process.env.GOOGLE_BOOKS_API_KEY}`
    : url;

interface GBVolume {
  id: string;
  volumeInfo: {
    title?: string;
    authors?: string[];
    description?: string;
    industryIdentifiers?: { type: string; identifier: string }[];
    imageLinks?: { thumbnail?: string; smallThumbnail?: string };
    pageCount?: number;
    publishedDate?: string;
    averageRating?: number;
    ratingsCount?: number;
    categories?: string[];
    language?: string;
  };
}

/** Fiches de lecture, résumés tiers, catalogues, revues: pas de vrais livres. */
export const isNoise = (title: string) =>
  /fiche de lecture|r[ée]sum[ée] (du livre|du roman|complet|de l.)|analyse (de l.|du livre)|study guide|summary of|catalogue d.une|^revue |bulletin |litrpg/i.test(
    title,
  );

function stripHtml(s?: string) {
  return s?.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").trim();
}

function fromVolume(v: GBVolume): ProviderBook | null {
  const i = v.volumeInfo;
  if (!i.title) return null;
  const cover = (i.imageLinks?.thumbnail ?? i.imageLinks?.smallThumbnail)
    ?.replace("http://", "https://")
    .replace("&edge=curl", "")
    .replace("zoom=1", "zoom=2");
  return {
    provider: "googlebooks",
    externalId: v.id,
    title: i.title,
    authors: i.authors ?? [],
    isbn13: toIsbn13(i.industryIdentifiers?.map((x) => x.identifier)),
    coverUrl: cover,
    description: stripHtml(i.description),
    pageCount: i.pageCount || undefined,
    publishedYear: yearOf(i.publishedDate),
    rating: i.averageRating,
    ratingsCount: i.ratingsCount,
    genres: genresFromCategories(i.categories),
    language: i.language,
  };
}

export const googleBooks: BookProvider = {
  id: "googlebooks",

  async search(query, limit = 20, opts) {
    const lang = opts?.lang ? `&langRestrict=${opts.lang}` : "";
    const start = opts?.offset ? `&startIndex=${opts.offset}` : "";
    const url = `${BASE}?q=${encodeURIComponent(query)}&maxResults=${Math.min(limit, 40)}&printType=books${lang}${start}`;
    const r = await getJson<{ items?: GBVolume[] }>(withKey(url), opts?.revalidate);
    return (r.items ?? [])
      .map(fromVolume)
      .filter((b): b is ProviderBook => !!b && !isNoise(b.title));
  },

  async getBook(externalId) {
    try {
      return fromVolume(await getJson<GBVolume>(withKey(`${BASE}/${encodeURIComponent(externalId)}`)));
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) return null;
      throw e;
    }
  },

  async findByIsbn(isbn13) {
    const r = await getJson<{ items?: GBVolume[] }>(withKey(`${BASE}?q=isbn:${isbn13}&maxResults=1`));
    return r.items?.[0] ? fromVolume(r.items[0]) : null;
  },
};

/** Dernières parutions en français. Google trie par date, pas par popularité, et date parfois dans le futur. */
export async function newestFrench(): Promise<{ book: ProviderBook; publishedDate: string }[]> {
  const books = [];
  for (const offset of [0, 20]) {
    if (!consumeGoogleBudget()) break;
    const url = `${BASE}?q=roman&orderBy=newest&langRestrict=fr&printType=books&maxResults=20&startIndex=${offset}`;
    const r = await getJson<{ items?: GBVolume[] }>(withKey(url), 6 * 3600);
    for (const volume of r.items ?? []) {
      const book = fromVolume(volume);
      const publishedDate = volume.volumeInfo.publishedDate;
      if (book?.language === "fr" && /^(9782|97910)/.test(book.isbn13 ?? "") &&
        book.coverUrl && book.authors.length && (book.description?.length ?? 0) >= 150 &&
        publishedDate && /^\d{4}-\d{2}-\d{2}$/.test(publishedDate) &&
        Date.parse(publishedDate) <= Date.now() && !isNoise(book.title)) {
        books.push({ book, publishedDate });
      }
    }
    if ((r.items?.length ?? 0) < 20) break;
  }
  return books;
}
