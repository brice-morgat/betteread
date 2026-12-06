import { db, type DbClient } from "./db";
import { bookHrefSync, STATUSES, type Status } from "./library";
import { toNoteDTO } from "./notes";
import type { NoteDTO } from "./schemas";
import {
  isValidTotal,
  MAX_CHAPTERS,
  MAX_TITLE_LENGTH,
  parseTitles,
  progressFromChapters,
  serializeTitles,
  titlesForTotal,
  visibleReadCount,
  type ChapterStateDTO,
} from "./chaptersCore";

export * from "./chaptersCore";

export async function getChapterState(userId: string, bookId: string, client: DbClient = db): Promise<ChapterStateDTO> {
  const [plan, read, notes] = await Promise.all([
    client.bookChapters.findUnique({ where: { userId_bookId: { userId, bookId } } }),
    client.chapterRead.findMany({ where: { userId, bookId }, select: { chapter: true }, orderBy: { chapter: "asc" } }),
    client.readingNote.groupBy({
      by: ["chapter"],
      where: { userId, bookId, chapter: { not: null } },
      _count: { _all: true },
    }),
  ]);
  const noteCounts: Record<number, number> = {};
  for (const g of notes) if (g.chapter !== null) noteCounts[g.chapter] = g._count._all;
  return { total: plan?.total ?? null, titles: titlesForTotal(plan?.titles, plan?.total ?? null), read: read.map((r) => r.chapter), noteCounts };
}

/** Définit (ou retire avec null) le nombre de chapitres. Ne supprime jamais ni lectures ni notes. */
export async function setChapterTotal(
  userId: string,
  bookId: string,
  total: number | null,
  client: DbClient = db,
): Promise<ChapterStateDTO> {
  if (total === null) {
    await client.bookChapters.deleteMany({ where: { userId, bookId } });
  } else {
    if (!isValidTotal(total)) throw new Error(`Entre 1 et ${MAX_CHAPTERS} chapitres.`);
    await client.bookChapters.upsert({
      where: { userId_bookId: { userId, bookId } },
      create: { userId, bookId, total },
      update: { total },
    });
  }
  return getChapterState(userId, bookId, client);
}

/**
 * Définit les titres personnalisés (index 0 = chapitre 1, chaîne vide = titre par défaut). Exige un nombre de chapitres.
 * Les titres au-delà de ceux fournis (masqués après une réduction de N) sont conservés.
 */
export async function setChapterTitles(
  userId: string,
  bookId: string,
  titles: string[],
  client: DbClient = db,
): Promise<ChapterStateDTO> {
  if (titles.length > MAX_CHAPTERS) throw new Error(`Au plus ${MAX_CHAPTERS} titres.`);
  if (titles.some((t) => typeof t !== "string" || t.length > MAX_TITLE_LENGTH)) {
    throw new Error(`Un titre fait au plus ${MAX_TITLE_LENGTH} caractères.`);
  }
  const plan = await client.bookChapters.findUnique({ where: { userId_bookId: { userId, bookId } } });
  if (!plan) throw new Error("Indiquez d'abord le nombre de chapitres.");
  const kept = parseTitles(plan.titles).slice(titles.length);
  await client.bookChapters.update({
    where: { id: plan.id },
    data: { titles: serializeTitles([...titles, ...kept]) },
  });
  return getChapterState(userId, bookId, client);
}

/**
 * Marque un chapitre lu ou non lu (état absolu, rejouable). `percent` est le pourcentage à appliquer à la
 * progression (appliqué par l'appelant) ou null: jamais de baisse, rien si le livre est déjà terminé ou si N est inconnu.
 */
export async function setChapterRead(
  userId: string,
  bookId: string,
  chapter: number,
  read: boolean,
  client: DbClient = db,
): Promise<{ state: ChapterStateDTO; percent: number | null }> {
  if (!Number.isInteger(chapter) || chapter < 1 || chapter > MAX_CHAPTERS) {
    throw new Error(`Chapitre entre 1 et ${MAX_CHAPTERS}.`);
  }
  if (read) {
    await client.chapterRead.upsert({
      where: { userId_bookId_chapter: { userId, bookId, chapter } },
      create: { userId, bookId, chapter },
      update: {}, // déjà lu: readAt ne change pas
    });
  } else {
    await client.chapterRead.deleteMany({ where: { userId, bookId, chapter } });
  }
  const state = await getChapterState(userId, bookId, client);
  let percent: number | null = null;
  if (read && state.total !== null) {
    const [progress, statusItem] = await Promise.all([
      client.readingProgress.findUnique({ where: { userId_bookId: { userId, bookId } } }),
      client.shelfItem.findFirst({
        where: { bookId, shelf: { userId, kind: { in: [...STATUSES] } } },
        include: { shelf: true },
      }),
    ]);
    const status = (statusItem?.shelf.kind ?? null) as Status | null;
    if (status !== "read") {
      percent = progressFromChapters(progress?.percent ?? 0, visibleReadCount(state.read, state.total), state.total);
    }
  }
  return { state, percent };
}

export interface CurrentReading {
  bookId: string;
  href: string;
  title: string;
  authors: string[];
  coverUrl?: string;
  percent: number;
  currentPage: number | null;
  /** Notes rattachées à un chapitre (celles sans chapitre ne sont pas chargées ici). */
  notes: NoteDTO[];
  chapters: ChapterStateDTO;
}

const parseAuthors = (s: string): string[] => {
  try {
    const a = JSON.parse(s);
    return Array.isArray(a) ? a.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

/** Lectures en cours, la plus récemment avancée d'abord. Requêtes groupées (pas de N+1). */
export async function listCurrentReadings(
  userId: string,
  limit = 3,
): Promise<{ items: CurrentReading[]; totalCount: number }> {
  const where = { shelf: { userId, kind: "reading" } };
  const shelfItems = await db.shelfItem.findMany({ where, include: { book: { include: { externalRefs: true } } } });
  const totalCount = shelfItems.length;
  if (totalCount === 0) return { items: [], totalCount };

  const bookIds = shelfItems.map((i) => i.bookId);
  const [progress, plans, reads, notes] = await Promise.all([
    db.readingProgress.findMany({ where: { userId, bookId: { in: bookIds } } }),
    db.bookChapters.findMany({ where: { userId, bookId: { in: bookIds } } }),
    db.chapterRead.findMany({ where: { userId, bookId: { in: bookIds } }, orderBy: { chapter: "asc" } }),
    db.readingNote.findMany({
      where: { userId, bookId: { in: bookIds }, chapter: { not: null } },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const progressOf = new Map(progress.map((p) => [p.bookId, p]));
  const sorted = [...shelfItems]
    .sort(
      (a, b) =>
        (progressOf.get(b.bookId)?.updatedAt.getTime() ?? b.addedAt.getTime()) -
        (progressOf.get(a.bookId)?.updatedAt.getTime() ?? a.addedAt.getTime()),
    )
    .slice(0, limit);

  const items = sorted.map(({ book }): CurrentReading => {
    const noteCounts: Record<number, number> = {};
    const plan = plans.find((p) => p.bookId === book.id);
    const own = notes.filter((n) => n.bookId === book.id);
    for (const n of own) if (n.chapter !== null) noteCounts[n.chapter] = (noteCounts[n.chapter] ?? 0) + 1;
    return {
      notes: own.map(toNoteDTO),
      bookId: book.id,
      href: bookHrefSync(book),
      title: book.title,
      authors: parseAuthors(book.authors),
      coverUrl: book.coverUrl ?? undefined,
      percent: progressOf.get(book.id)?.percent ?? 0,
      currentPage: progressOf.get(book.id)?.currentPage ?? null,
      chapters: {
        total: plan?.total ?? null,
        titles: titlesForTotal(plan?.titles, plan?.total ?? null),
        read: reads.filter((r) => r.bookId === book.id).map((r) => r.chapter),
        noteCounts,
      },
    };
  });
  return { items, totalCount };
}
