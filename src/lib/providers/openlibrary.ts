import { cleanGenres } from "./genres";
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
  editions?: { docs?: OLEdition[] };
}

/** Édition la plus proche de la langue demandée (paramètre «lang»). */
interface OLEdition {
  title?: string;
  isbn?: string[];
  cover_i?: number;
  language?: string[];
}

const EDITION_FIELDS = `${FIELDS},editions,editions.title,editions.isbn,editions.cover_i,editions.language`;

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

async function searchDocs(q: string, limit: number, extra = ""): Promise<OLDoc[]> {
  const url = `${BASE}/search.json?q=${encodeURIComponent(q)}&limit=${limit}&fields=${extra ? EDITION_FIELDS : FIELDS}${extra}`;
  return (await getJson<{ docs: OLDoc[] }>(url)).docs ?? [];
}

/** ISBN-13 d'une édition; certaines n'ont que l'ancien ISBN-10. */
function editionIsbn(list: string[] = []): string | undefined {
  const isbn13 = toIsbn13(list);
  if (isbn13) return isbn13;
  const old = list.find((x) => /^\d{9}[\dX]$/.test(x));
  if (!old) return undefined;
  const body = `978${old.slice(0, 9)}`;
  const sum = [...body].reduce((n, d, i) => n + Number(d) * (i % 2 ? 3 : 1), 0);
  return `${body}${(10 - (sum % 10)) % 10}`;
}

function isFrench(e: OLEdition): boolean {
  if (e.language?.length) return e.language.includes("fre");
  // Langue non renseignée: les ISBN 978-2 et 979-10 sont ceux de l'édition francophone.
  return /^(9782|97910)/.test(editionIsbn(e.isbn) ?? "");
}

/** Le livre tel qu'édité en français quand Open Library connaît cette édition. */
function fromFrenchDoc(d: OLDoc): ProviderBook {
  const work = fromDoc(d);
  const e = d.editions?.docs?.[0];
  // Sans édition française, pas d'ISBN: celui de l'œuvre désignerait n'importe quelle langue.
  if (!e || !isFrench(e)) return { ...work, isbn13: undefined };
  return {
    ...work,
    title: e.title ?? work.title,
    isbn13: editionIsbn(e.isbn),
    coverUrl: olCover(e.cover_i, "L") ?? work.coverUrl,
    pageCount: work.pageCount,
  };
}

export interface LookupHit {
  /** Titres sous lesquels l'œuvre peut être reconnue (œuvre et édition). */
  titles: string[];
  book: ProviderBook;
}

/**
 * Recherche pour rapprocher un titre d'un classement (cache long). Les deux formes se complètent:
 * par champs, elle supporte apostrophes et mots courants; libre, elle trouve les titres traduits.
 */
export async function lookupOpenLibrary(
  query: { title: string; author: string } | { q: string },
  lang?: "fr",
): Promise<LookupHit[]> {
  const params = new URLSearchParams({ ...query, limit: "5", fields: EDITION_FIELDS, lang: lang ?? "en" });
  const docs = (await getJson<{ docs: OLDoc[] }>(`${BASE}/search.json?${params}`, 7 * 86400)).docs ?? [];
  return docs.map((d) => ({
    titles: [d.editions?.docs?.[0]?.title, d.title].filter((t): t is string => !!t),
    book: lang ? fromFrenchDoc(d) : { ...fromDoc(d), isbn13: undefined },
  }));
}

/** Recherche limitée aux œuvres ayant une édition française: secours quand Google Books est indisponible. */
export async function searchFrench(query: string, limit: number, offset = 0): Promise<ProviderBook[]> {
  const docs = await searchDocs(query, limit, `&lang=fr&language=fre&offset=${offset}`);
  return docs.map(fromFrenchDoc);
}

/** Description et sujets de l'œuvre (même requête): facultatifs. */
async function workDetails(workId: string): Promise<{ description?: string; genres?: string[] }> {
  try {
    const work = await getJson<{ description?: string | { value: string }; subjects?: string[] }>(
      `${BASE}/works/${workId}.json`,
    );
    const d = work.description;
    return {
      description: typeof d === "string" ? d : d?.value,
      genres: cleanGenres(Array.isArray(work.subjects) ? work.subjects : undefined),
    };
  } catch {
    return {};
  }
}

export const openLibrary: BookProvider = {
  id: "openlibrary",

  async search(query, limit = 20, opts) {
    const url = `${BASE}/search.json?q=${encodeURIComponent(query)}&limit=${limit}&fields=${FIELDS}&offset=${opts?.offset ?? 0}`;
    return ((await getJson<{ docs: OLDoc[] }>(url)).docs ?? []).map(fromDoc);
  },

  async getBook(externalId) {
    const [doc] = await searchDocs(`key:/works/${externalId}`, 1);
    if (!doc) return null;
    const book = fromDoc(doc);
    Object.assign(book, await workDetails(externalId));
    return book;
  },

  async findByIsbn(isbn13) {
    const [doc] = await searchDocs(`isbn:${isbn13}`, 1, "&lang=fr");
    if (!doc) return null;
    // On garde l'ISBN demandé et le titre de cette édition, pas ceux de l'œuvre d'origine.
    const e = doc.editions?.docs?.[0];
    const matched = e?.isbn?.includes(isbn13) ? e : undefined;
    const book = fromDoc(doc);
    return {
      ...book,
      isbn13,
      title: matched?.title ?? book.title,
      coverUrl: olCover(matched?.cover_i, "L") ?? book.coverUrl,
      ...(await workDetails(book.externalId)),
    };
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

export async function booksWithTrope(subject: string, french: boolean, page = 1): Promise<CoverItem[]> {
  const params = new URLSearchParams({
    q: `subject:"${subject}"`, fields: "key,title,author_name,cover_i,ratings_count,language", limit: "30", sort: "rating",
    page: String(page),
  });
  type Hit = OLRowWork & { ratings_count?: number; language?: string[] };
  const result = await getJson<{ docs?: Hit[] }>(`${BASE}/search.json?${params}`, 7 * 86400);
  const frenchEdition = (book: Hit) => Number(french && !!book.language?.includes("fre"));
  return (result.docs ?? []).filter((b) => b.key && b.title && b.author_name?.length && b.cover_i)
    .sort((a, b) => frenchEdition(b) - frenchEdition(a) || (b.ratings_count ?? 0) - (a.ratings_count ?? 0))
    .map(toCover);
}
