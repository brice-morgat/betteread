import { getJson, toIsbn13 } from "./http";
import type { BookProvider, ProviderBook } from "./types";

const BASE = "https://openlibrary.org";
const FIELDS =
  "key,title,author_name,isbn,cover_i,first_publish_year,number_of_pages_median,ratings_average,ratings_count";

interface OLDoc {
  key: string; // /works/OL123W
  title: string;
  author_name?: string[];
  isbn?: string[];
  cover_i?: number;
  first_publish_year?: number;
  number_of_pages_median?: number;
  ratings_average?: number;
  ratings_count?: number;
}

const idOf = (key: string) => key.replace("/works/", "");
export const olCover = (coverId?: number, size: "M" | "L" = "M") =>
  coverId ? `https://covers.openlibrary.org/b/id/${coverId}-${size}.jpg` : undefined;

function fromDoc(d: OLDoc): ProviderBook {
  return {
    provider: "openlibrary",
    externalId: idOf(d.key),
    title: d.title,
    authors: d.author_name ?? [],
    isbn13: toIsbn13(d.isbn),
    coverUrl: olCover(d.cover_i, "L"),
    pageCount: d.number_of_pages_median,
    publishedYear: d.first_publish_year,
    rating: d.ratings_average ? Math.round(d.ratings_average * 100) / 100 : undefined,
    ratingsCount: d.ratings_count,
  };
}

async function searchDocs(q: string, limit: number): Promise<OLDoc[]> {
  const url = `${BASE}/search.json?q=${encodeURIComponent(q)}&limit=${limit}&fields=${FIELDS}`;
  return (await getJson<{ docs: OLDoc[] }>(url)).docs ?? [];
}

export const openLibrary: BookProvider = {
  id: "openlibrary",

  async search(query, limit = 20) {
    return (await searchDocs(query, limit)).map(fromDoc);
  },

  async getBook(externalId) {
    const [doc] = await searchDocs(`key:/works/${externalId}`, 1);
    if (!doc) return null;
    const book = fromDoc(doc);
    try {
      const work = await getJson<{ description?: string | { value: string } }>(
        `${BASE}/works/${externalId}.json`,
      );
      const d = work.description;
      book.description = typeof d === "string" ? d : d?.value;
    } catch {
      /* description facultative */
    }
    return book;
  },

  async findByIsbn(isbn13) {
    const [doc] = await searchDocs(`isbn:${isbn13}`, 1);
    return doc ? fromDoc(doc) : null;
  },
};

/** Rangées de découverte (couvertures seulement: synopsis/notes chargés au clic). */
export interface CoverItem {
  id: string; // ol_<id>
  title: string;
  authors: string[];
  coverUrl?: string;
}

interface OLRowWork {
  key: string;
  title: string;
  author_name?: string[];
  authors?: { name: string }[];
  cover_i?: number;
  cover_id?: number;
}

function toCover(w: OLRowWork): CoverItem {
  return {
    id: `ol_${idOf(w.key)}`,
    title: w.title,
    authors: w.author_name ?? w.authors?.map((a) => a.name) ?? [],
    coverUrl: olCover(w.cover_i ?? w.cover_id, "M"),
  };
}

export async function trending(limit = 20): Promise<CoverItem[]> {
  const r = await getJson<{ works: OLRowWork[] }>(`${BASE}/trending/daily.json?limit=${limit}`, 1800);
  return r.works.filter((w) => w.cover_i).map(toCover);
}

export async function bySubject(subject: string, limit = 20): Promise<CoverItem[]> {
  const r = await getJson<{ works: OLRowWork[] }>(
    `${BASE}/subjects/${encodeURIComponent(subject)}.json?limit=${limit}`,
    21600,
  );
  return r.works.filter((w) => w.cover_id).map(toCover);
}
