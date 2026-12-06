import type { ReadingNote, Review } from "@prisma/client";
import { db, type DbClient } from "./db";
import type { NoteDTO, ReviewDTO } from "./schemas";

export const toNoteDTO = (n: ReadingNote): NoteDTO => ({
  id: n.id,
  content: n.content,
  page: n.page,
  isQuote: n.isQuote,
  chapter: n.chapter,
  createdAt: n.createdAt.toISOString(),
});

export const toReviewDTO = (r: Review): ReviewDTO => ({
  rating: r.rating,
  content: r.content,
  updatedAt: r.updatedAt.toISOString(),
});

export async function listNotes(userId: string, bookId: string): Promise<NoteDTO[]> {
  const notes = await db.readingNote.findMany({
    where: { userId, bookId },
    orderBy: { createdAt: "desc" },
  });
  return notes.map(toNoteDTO);
}

/** Crée une note. Rejouer le même clientId (synchro hors ligne) ne crée pas de doublon. */
export async function createNote(
  userId: string,
  bookId: string,
  data: { content: string; page?: number | null; isQuote: boolean; chapter?: number | null; clientId?: string },
  client: DbClient = db,
) {
  if (data.clientId) {
    const existing = await client.readingNote.findUnique({ where: { clientId: data.clientId } });
    if (existing) {
      if (existing.userId !== userId) throw new Error("Conflit d'identifiant");
      return existing;
    }
  }
  return client.readingNote.create({
    data: {
      userId,
      bookId,
      content: data.content,
      page: data.page ?? null,
      isQuote: data.isQuote,
      chapter: data.chapter ?? null,
      clientId: data.clientId,
    },
  });
}

/** Retourne le bookId de la note si elle appartient à l'utilisateur, sinon null. */
export async function updateNote(
  userId: string,
  id: string,
  patch: { content?: string; page?: number | null; isQuote?: boolean; chapter?: number | null },
): Promise<string | null> {
  const note = await db.readingNote.findFirst({ where: { id, userId } });
  if (!note) return null;
  await db.readingNote.update({ where: { id }, data: patch });
  return note.bookId;
}

export async function deleteNote(userId: string, id: string): Promise<string | null> {
  const note = await db.readingNote.findFirst({ where: { id, userId } });
  if (!note) return null;
  await db.readingNote.delete({ where: { id } });
  return note.bookId;
}

export async function getReview(userId: string, bookId: string, client: DbClient = db): Promise<ReviewDTO | null> {
  const r = await client.review.findUnique({ where: { userId_bookId: { userId, bookId } } });
  return r ? toReviewDTO(r) : null;
}

/** Un seul avis par livre et par utilisateur. Un avis vide sans note est supprimé. */
export async function saveReview(
  userId: string,
  bookId: string,
  data: { rating: number | null; content: string },
  client: DbClient = db,
): Promise<ReviewDTO | null> {
  if (!data.content && data.rating === null) {
    await client.review.updateMany({ where: { userId, bookId, comments: { some: {} } }, data: { content: "", rating: null, visibility: "private" } });
    await client.review.deleteMany({ where: { userId, bookId, comments: { none: {} } } });
    return null;
  }
  const r = await client.review.upsert({
    where: { userId_bookId: { userId, bookId } },
    create: { userId, bookId, rating: data.rating, content: data.content },
    update: { rating: data.rating, content: data.content },
  });
  return toReviewDTO(r);
}
