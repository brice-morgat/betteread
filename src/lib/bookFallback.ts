import type { Book, ExternalRef } from "@prisma/client";
import { db } from "./db";
import { enrichWithStored } from "./enrich";
import { findBook } from "./library";
import { getBookById } from "./providers/aggregate";
import { ProviderUnavailableError } from "./providers/http";
import type { MergedBook, ProviderId } from "./providers/types";

function authorsOf(json: string): string[] {
  try {
    const list: unknown = JSON.parse(json);
    return Array.isArray(list) ? list.filter((a): a is string => typeof a === "string") : [];
  } catch {
    return [];
  }
}

/** Fiche reconstruite à partir de la base, sous l'identifiant demandé. */
export function fromStored(id: string, book: Book, refs: ExternalRef[]): MergedBook {
  const authors = authorsOf(book.authors);
  const ratings: MergedBook["ratings"] = {};
  const sources: MergedBook["sources"] = {};
  for (const r of refs) {
    const provider = r.provider as ProviderId;
    if (r.rating) ratings[provider] = { rating: r.rating, count: r.ratingsCount ?? undefined };
    sources[provider] = { provider, externalId: r.externalId, title: book.title, authors };
  }
  return {
    id,
    title: book.title,
    authors,
    isbn13: book.isbn13 ?? undefined,
    coverUrl: book.coverUrl ?? undefined,
    description: book.description ?? undefined,
    pageCount: book.pageCount ?? undefined,
    publishedYear: book.publishedYear ?? undefined,
    ratings,
    sources,
  };
}

/**
 * Fiche d'un livre: les fournisseurs d'abord, sinon ce que la base connaît déjà.
 * null: le livre n'existe nulle part. ProviderUnavailableError: impossible à dire pour l'instant.
 */
export async function loadBook(id: string): Promise<MergedBook | null> {
  let found: MergedBook | null = null;
  let outage: ProviderUnavailableError | null = null;
  try {
    found = await getBookById(id);
  } catch (e) {
    if (!(e instanceof ProviderUnavailableError)) throw e;
    outage = e;
  }
  if (!found) {
    const book = await findBook(id);
    if (book) found = fromStored(id, book, await db.externalRef.findMany({ where: { bookId: book.id } }));
  }
  if (found) return enrichWithStored(found);
  if (outage) throw outage;
  return null;
}
