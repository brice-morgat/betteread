import type { Book } from "@prisma/client";
import { db } from "./db";
import type { GoodreadsRow } from "./goodreadsCsv";
import { addToList, createList, getState, setStatus } from "./library";
import { createNote, getReview, saveReview } from "./notes";

export interface ImportSummary {
  total: number;
  booksCreated: number;
  booksMatched: number;
  statusSet: number;
  statusUpdated: number; // statut local remplacé par celui de Goodreads (synchro à double sens)
  statusKept: number; // le livre avait déjà un statut ici: on ne l'écrase pas
  listsAdded: number;
  reviewsAdded: number;
  reviewsKept: number;
  notesAdded: number;
  errors: { title: string; message: string }[];
}

/** Un changement fait ici n'a pas encore été envoyé à Goodreads: il ne doit pas être écrasé par la lecture. */
const hasPendingOp = async (userId: string, bookId: string) =>
  (await db.syncOp.count({ where: { userId, bookId, status: "pending" } })) > 0;

const coverFor = (isbn13?: string) =>
  isbn13 ? `https://covers.openlibrary.org/b/isbn/${isbn13}-L.jpg?default=false` : null;

async function findOrCreateBook(row: GoodreadsRow): Promise<{ book: Book; created: boolean }> {
  let book: Book | null = null;

  if (row.goodreadsId) {
    const ref = await db.externalRef.findUnique({
      where: { provider_externalId: { provider: "goodreads", externalId: row.goodreadsId } },
      include: { book: true },
    });
    book = ref?.book ?? null;
  }
  if (!book && row.isbn13) book = await db.book.findUnique({ where: { isbn13: row.isbn13 } });

  let created = false;
  if (!book) {
    book = await db.book.create({
      data: {
        title: row.title,
        authors: JSON.stringify(row.authors),
        isbn13: row.isbn13,
        coverUrl: row.coverUrl ?? coverFor(row.isbn13),
        description: row.description,
        pageCount: row.pageCount,
        publishedYear: row.year,
      },
    });
    created = true;
  } else {
    // On complète seulement ce qui manque: jamais d'écrasement de données déjà présentes.
    const fill: Partial<Pick<Book, "description" | "coverUrl" | "pageCount" | "publishedYear">> = {};
    if (!book.description && row.description) fill.description = row.description;
    if (!book.coverUrl && (row.coverUrl ?? coverFor(row.isbn13))) fill.coverUrl = row.coverUrl ?? coverFor(row.isbn13);
    if (!book.pageCount && row.pageCount) fill.pageCount = row.pageCount;
    if (!book.publishedYear && row.year) fill.publishedYear = row.year;
    if (Object.keys(fill).length) book = await db.book.update({ where: { id: book.id }, data: fill });
  }

  if (row.goodreadsId) {
    await db.externalRef.upsert({
      where: { provider_externalId: { provider: "goodreads", externalId: row.goodreadsId } },
      create: {
        bookId: book.id,
        provider: "goodreads",
        externalId: row.goodreadsId,
        rating: row.averageRating,
        ratingsCount: row.ratingsCount,
        apiId: row.apiId,
      },
      // Ne remplace pas une note connue par une absence de note.
      update: {
        ...(row.averageRating !== undefined && { rating: row.averageRating }),
        ...(row.ratingsCount !== undefined && { ratingsCount: row.ratingsCount }),
        ...(row.apiId !== undefined && { apiId: row.apiId }),
      },
    });
  }
  return { book, created };
}

/** Import additif et idempotent: relancer le même fichier ne crée aucun doublon, et rien de local n'est écrasé. */
export async function importGoodreadsRows(
  userId: string,
  rows: GoodreadsRow[],
  opts: { goodreadsWins?: boolean } = {},
): Promise<ImportSummary> {
  const s: ImportSummary = {
    total: rows.length,
    booksCreated: 0,
    booksMatched: 0,
    statusSet: 0,
    statusUpdated: 0,
    statusKept: 0,
    listsAdded: 0,
    reviewsAdded: 0,
    reviewsKept: 0,
    notesAdded: 0,
    errors: [],
  };

  for (const row of rows) {
    try {
      const { book, created } = await findOrCreateBook(row);
      if (created) s.booksCreated++;
      else s.booksMatched++;

      // Statut de lecture
      if (row.status) {
        const current = (await getState(userId, book.id)).status;
        if (current === null) {
          await setStatus(userId, book.id, row.status);
          s.statusSet++;
          const dates: { startedAt?: Date; finishedAt?: Date } = {};
          if (row.dateStarted) dates.startedAt = row.dateStarted;
          if (row.status === "read" && row.dateRead) {
            dates.finishedAt = row.dateRead;
            dates.startedAt ??= row.dateAdded ?? row.dateRead;
          }
          if (Object.keys(dates).length) {
            await db.readingProgress.update({
              where: { userId_bookId: { userId, bookId: book.id } },
              data: dates,
            });
          }
        } else if (current !== row.status) {
          // Synchro à double sens (écriture activée): Goodreads fait foi, sauf si un changement local attend d'y être envoyé.
          if (opts.goodreadsWins && !(await hasPendingOp(userId, book.id))) {
            await setStatus(userId, book.id, row.status);
            s.statusUpdated++;
          } else s.statusKept++;
        }
      }

      // Étagères personnalisées → listes
      for (const name of row.customShelves) {
        const list = await createList(userId, name);
        await addToList(userId, list.id, book.id);
        s.listsAdded++;
      }

      // Note + avis (jamais d'écrasement d'un avis déjà écrit ici)
      if (row.rating !== null || row.review) {
        if (await getReview(userId, book.id)) s.reviewsKept++;
        else {
          await saveReview(userId, book.id, { rating: row.rating, content: row.review });
          s.reviewsAdded++;
        }
      }

      // Notes privées Goodreads → note de lecture (identifiant stable: pas de doublon)
      if (row.privateNotes) {
        const clientId = `gr:${userId}:${row.goodreadsId || book.id}`;
        const before = await db.readingNote.findUnique({ where: { clientId } });
        if (!before) {
          await createNote(userId, book.id, { content: row.privateNotes, isQuote: false, clientId });
          s.notesAdded++;
        }
      }
    } catch (e) {
      if (s.errors.length < 20) {
        s.errors.push({ title: row.title, message: e instanceof Error ? e.message : "Erreur" });
      }
    }
  }
  return s;
}
