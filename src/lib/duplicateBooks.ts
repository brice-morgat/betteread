/**
 * Un même livre arrivé par deux chemins (Goodreads sans ISBN, catalogue de l'application…) ne doit avoir qu'une fiche.
 * Le rapprochement par titre + auteur est celui des classements (providers/match.ts): prudent, tomes distincts.
 */
import type { Book } from "@prisma/client";
import { db, type DbClient } from "./db";
const STATUSES = ["to-read", "reading", "read"] as const; // celles de library.ts (évite un import circulaire)
import { authorMatches, titleMatches } from "./providers/match";

const authorsOf = (b: { authors: string }): string[] => {
  try {
    const a = JSON.parse(b.authors);
    return Array.isArray(a) ? a.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

type Described = { title: string; authors: string[] };

/** Même œuvre: titres identiques dans les deux sens (tome compris) et un auteur en commun. */
export function sameWork(a: Described, b: Described): boolean {
  return (
    !!a.title.trim() &&
    titleMatches(a.title, b.title) &&
    titleMatches(b.title, a.title) &&
    a.authors.length > 0 &&
    authorMatches(a.authors, b.authors)
  );
}

/** Livre déjà en base qui est le même que celui décrit, ou null. */
export async function findSameWork(wanted: Described, client: DbClient = db): Promise<Book | null> {
  const books = await client.book.findMany({ orderBy: { createdAt: "asc" } });
  return books.find((b) => sameWork(wanted, { title: b.title, authors: authorsOf(b) })) ?? null;
}

/**
 * Verse `drop` dans `keep`, puis supprime `drop`. Les données de `keep` l'emportent en cas de double
 * (statut, progression, avis): rien n'est écrasé, seul ce qui manque est repris. Notes de lecture: toutes conservées.
 */
export async function mergeBookInto(keepId: string, dropId: string, client: DbClient = db): Promise<void> {
  if (keepId === dropId) return;
  const [keep, drop] = await Promise.all([
    client.book.findUniqueOrThrow({ where: { id: keepId } }),
    client.book.findUniqueOrThrow({ where: { id: dropId } }),
  ]);

  await client.externalRef.updateMany({ where: { bookId: dropId }, data: { bookId: keepId } });
  await client.readingNote.updateMany({ where: { bookId: dropId }, data: { bookId: keepId } });
  await client.readingSession.updateMany({ where: { bookId: dropId }, data: { bookId: keepId } });
  await client.syncOp.updateMany({ where: { bookId: dropId }, data: { bookId: keepId } });

  // Une ligne par (utilisateur, livre): celle de `keep` reste, sinon celle de `drop` est reprise.
  for (const row of await client.readingProgress.findMany({ where: { bookId: dropId } })) {
    const has = await client.readingProgress.findUnique({ where: { userId_bookId: { userId: row.userId, bookId: keepId } } });
    if (!has) await client.readingProgress.update({ where: { id: row.id }, data: { bookId: keepId } });
  }
  for (const row of await client.bookChapters.findMany({ where: { bookId: dropId } })) {
    const has = await client.bookChapters.findUnique({ where: { userId_bookId: { userId: row.userId, bookId: keepId } } });
    if (!has) await client.bookChapters.update({ where: { id: row.id }, data: { bookId: keepId } });
  }
  // Un chapitre lu des deux côtés n'est pas dupliqué (clé unique): celui de `drop` part avec la cascade.
  for (const row of await client.chapterRead.findMany({ where: { bookId: dropId } })) {
    const has = await client.chapterRead.findUnique({
      where: { userId_bookId_chapter: { userId: row.userId, bookId: keepId, chapter: row.chapter } },
    });
    if (!has) await client.chapterRead.update({ where: { id: row.id }, data: { bookId: keepId } });
  }
  // Étiquettes personnelles: même règle (clé unique utilisateur + livre + trope).
  for (const row of await client.bookTag.findMany({ where: { bookId: dropId } })) {
    const has = await client.bookTag.findUnique({
      where: { userId_bookId_slug: { userId: row.userId, bookId: keepId, slug: row.slug } },
    });
    if (!has) await client.bookTag.update({ where: { id: row.id }, data: { bookId: keepId } });
  }
  for (const row of await client.review.findMany({ where: { bookId: dropId } })) {
    const has = await client.review.findUnique({ where: { userId_bookId: { userId: row.userId, bookId: keepId } } });
    if (!has) await client.review.update({ where: { id: row.id }, data: { bookId: keepId } });
  }
  for (const row of await client.goodreadsSnapshot.findMany({ where: { bookId: dropId } })) {
    const has = await client.goodreadsSnapshot.findUnique({ where: { userId_bookId: { userId: row.userId, bookId: keepId } } });
    if (!has) await client.goodreadsSnapshot.update({ where: { id: row.id }, data: { bookId: keepId } });
  }
  for (const item of await client.shelfItem.findMany({ where: { bookId: dropId }, include: { shelf: true } })) {
    const inShelf = await client.shelfItem.findUnique({ where: { shelfId_bookId: { shelfId: item.shelfId, bookId: keepId } } });
    const isStatus = (STATUSES as readonly string[]).includes(item.shelf.kind);
    // Un seul statut par livre: celui de `keep` si les deux en ont un.
    const hasOtherStatus =
      isStatus &&
      !!(await client.shelfItem.findFirst({
        where: { bookId: keepId, shelf: { userId: item.shelf.userId, kind: { in: [...STATUSES] } } },
      }));
    if (!inShelf && !hasOtherStatus) await client.shelfItem.update({ where: { id: item.id }, data: { bookId: keepId } });
  }

  await client.book.delete({ where: { id: dropId } }); // supprime en cascade ce qui n'a pas été repris
  // Complète seulement ce qui manque (après la suppression: l'ISBN est unique).
  const fill: Partial<Pick<Book, "isbn13" | "description" | "coverUrl" | "pageCount" | "publishedYear">> = {};
  if (!keep.isbn13 && drop.isbn13) fill.isbn13 = drop.isbn13;
  if (!keep.description && drop.description) fill.description = drop.description;
  if (!keep.coverUrl && drop.coverUrl) fill.coverUrl = drop.coverUrl;
  if (!keep.pageCount && drop.pageCount) fill.pageCount = drop.pageCount;
  if (!keep.publishedYear && drop.publishedYear) fill.publishedYear = drop.publishedYear;
  if (Object.keys(fill).length) await client.book.update({ where: { id: keepId }, data: fill });
}

/** Fusionne les doublons parmi les livres de cet utilisateur. Retourne le nombre de fiches supprimées. */
export async function mergeDuplicates(userId: string): Promise<number> {
  const mine = await db.book.findMany({
    where: {
      OR: [
        { shelfItems: { some: { shelf: { userId } } } },
        { progress: { some: { userId } } },
        { reviews: { some: { userId } } },
        { notes: { some: { userId } } },
        { grSnapshots: { some: { userId } } },
        { chaptersRead: { some: { userId } } },
        { chapterPlans: { some: { userId } } },
      ],
    },
    include: { externalRefs: true },
    orderBy: { createdAt: "asc" },
  });
  // La fiche à garder: celle qui a un ISBN (adresse /book/isbn_… de l'application), puis la plus ancienne.
  const rank = (b: (typeof mine)[number]) => (b.isbn13 ? 0 : 1);
  let merged = 0;
  const gone = new Set<string>();
  for (const a of mine) {
    if (gone.has(a.id)) continue;
    const group = mine.filter((b) => !gone.has(b.id) && sameWork({ title: a.title, authors: authorsOf(a) }, { title: b.title, authors: authorsOf(b) }));
    if (group.length < 2) continue;
    const [keep, ...others] = [...group].sort((x, y) => rank(x) - rank(y));
    for (const drop of others) {
      await db.$transaction((tx) => mergeBookInto(keep.id, drop.id, tx));
      gone.add(drop.id);
      merged++;
    }
  }
  return merged;
}
