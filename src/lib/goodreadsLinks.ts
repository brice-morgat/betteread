import { db } from "./db";

/** Page Goodreads où écrire un avis: le formulaire du livre si on le connaît, sinon une recherche. */
export async function goodreadsReviewUrl(bookId: string | null | undefined, book: { title: string; isbn13?: string | null }) {
  const ref = bookId ? await db.externalRef.findFirst({ where: { bookId, provider: "goodreads" } }) : null;
  if (ref) return `https://www.goodreads.com/review/edit/${ref.externalId}`;
  return `https://www.goodreads.com/search?q=${encodeURIComponent(book.isbn13 || book.title)}`;
}
