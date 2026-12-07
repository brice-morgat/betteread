/**
 * Complète un livre créé sans ISBN ni référence (import Goodreads qui n'en donnait pas: étagère "à lire" par
 * exemple) en le rapprochant de Google Books puis Open Library, comme le ferait une recherche normale.
 * Best-effort: une source en panne ou sans résultat n'empêche jamais l'import d'aboutir.
 */
import { db, type DbClient } from "./db";
import { resolveBook } from "./providers/aggregate";
import { ProviderUnavailableError } from "./providers/http";
import type { Book } from "@prisma/client";

function authorsOf(json: string): string[] {
  try {
    const list: unknown = JSON.parse(json);
    return Array.isArray(list) ? list.filter((a): a is string => typeof a === "string") : [];
  } catch {
    return [];
  }
}

const CATALOG_PROVIDERS = ["googlebooks", "openlibrary"] as const;

/** Ne tente rien si le livre a déjà de quoi ouvrir une vraie fiche (ISBN ou référence catalogue). */
async function alreadyResolved(book: Book, client: DbClient): Promise<boolean> {
  if (book.isbn13) return true;
  const ref = await client.externalRef.findFirst({
    where: { bookId: book.id, provider: { in: [...CATALOG_PROVIDERS] } },
  });
  return !!ref;
}

export async function enrichBareBook(bookId: string, client: DbClient = db): Promise<void> {
  const book = await client.book.findUnique({ where: { id: bookId } });
  if (!book || (await alreadyResolved(book, client))) return;
  const authors = authorsOf(book.authors);
  if (!authors.length) return;

  let merged;
  try {
    merged = await resolveBook(book.title, authors, { requireCover: false });
  } catch (e) {
    if (e instanceof ProviderUnavailableError) return; // retenté à la prochaine synchro
    throw e;
  }
  if (!merged) return;

  const fill: Partial<Pick<Book, "isbn13" | "coverUrl" | "description" | "pageCount" | "publishedYear">> = {};
  if (merged.isbn13 && !(await client.book.findUnique({ where: { isbn13: merged.isbn13 } }))) fill.isbn13 = merged.isbn13;
  if (!book.coverUrl && merged.coverUrl) fill.coverUrl = merged.coverUrl;
  if (!book.description && merged.description) fill.description = merged.description;
  if (!book.pageCount && merged.pageCount) fill.pageCount = merged.pageCount;
  if (!book.publishedYear && merged.publishedYear) fill.publishedYear = merged.publishedYear;
  if (Object.keys(fill).length) await client.book.update({ where: { id: book.id }, data: fill });

  for (const source of Object.values(merged.sources)) {
    if (!source || !CATALOG_PROVIDERS.includes(source.provider as (typeof CATALOG_PROVIDERS)[number])) continue;
    const existing = await client.externalRef.findUnique({
      where: { provider_externalId: { provider: source.provider, externalId: source.externalId } },
    });
    if (existing) continue;
    await client.externalRef
      .create({
        data: { bookId: book.id, provider: source.provider, externalId: source.externalId, rating: source.rating, ratingsCount: source.ratingsCount },
      })
      .catch(() => {}); // créée entre-temps par une autre synchro: sans conséquence
  }
}
