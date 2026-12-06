import type { Book } from "@prisma/client";
import { db, type DbClient } from "./db";
import { findSameWork } from "./duplicateBooks";
import { getBookById } from "./providers/aggregate";
import type { MergedBook } from "./providers/types";

export type Status = "to-read" | "reading" | "read";
export const STATUSES: Status[] = ["to-read", "reading", "read"];
const STATUS_NAME: Record<Status, string> = { "to-read": "À lire", reading: "En cours", read: "Lus" };

export interface LibraryState {
  bookId: string | null;
  status: Status | null;
  progress: { currentPage: number; percent: number } | null;
  pageCount: number | null;
  listIds: string[];
}

export const EMPTY_STATE: LibraryState = {
  bookId: null,
  status: null,
  progress: null,
  pageCount: null,
  listIds: [],
};

const EXTERNAL = /^(isbn|ol|gb)_(.+)$/;
const PROVIDER = { ol: "openlibrary", gb: "googlebooks" } as const;
const PREFIX = { openlibrary: "ol", googlebooks: "gb" } as const;

/** Clamp d'un pourcentage entier 0..100. */
export const clampPercent = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/** Calcule page/pourcentage cohérents selon ce que l'utilisateur a saisi. */
export function computeProgress(
  input: { currentPage?: number; percent?: number },
  pageCount: number | null,
): { currentPage: number; percent: number } {
  if (input.currentPage !== undefined) {
    const page = Math.max(0, Math.round(input.currentPage));
    const capped = pageCount ? Math.min(page, pageCount) : page;
    return { currentPage: capped, percent: pageCount ? clampPercent((capped / pageCount) * 100) : 0 };
  }
  const percent = clampPercent(input.percent ?? 0);
  return { currentPage: pageCount ? Math.round((percent / 100) * pageCount) : 0, percent };
}

/** Retrouve un livre déjà en base à partir d'un identifiant externe (isbn_/ol_/gb_) ou interne. */
export async function findBook(ref: string): Promise<Book | null> {
  const m = ref.match(EXTERNAL);
  if (!m) return db.book.findUnique({ where: { id: ref } });
  const [, kind, value] = m;
  if (kind === "isbn") {
    const byIsbn = await db.book.findUnique({ where: { isbn13: value } });
    if (byIsbn) return byIsbn;
    return null;
  }
  const r = await db.externalRef.findUnique({
    where: { provider_externalId: { provider: PROVIDER[kind as "ol" | "gb"], externalId: value } },
    include: { book: true },
  });
  return r?.book ?? null;
}

/** Retrouve ou crée le livre en base (première fois qu'on l'ajoute à la bibliothèque). */
export async function ensureBook(ref: string): Promise<Book | null> {
  const existing = await findBook(ref);
  if (existing) return existing;
  if (!EXTERNAL.test(ref)) return null;

  const merged = await getBookById(ref);
  if (!merged) return null;

  // Le livre fusionné peut déjà exister sous une autre référence (autre fournisseur).
  for (const s of Object.values(merged.sources)) {
    if (!s) continue;
    const r = await db.externalRef.findUnique({
      where: { provider_externalId: { provider: s.provider, externalId: s.externalId } },
      include: { book: true },
    });
    if (r) return r.book;
  }
  if (merged.isbn13) {
    const byIsbn = await db.book.findUnique({ where: { isbn13: merged.isbn13 } });
    if (byIsbn) return byIsbn;
  }

  const sameWork = await findSameWork({ title: merged.title, authors: merged.authors });
  const book =
    sameWork ??
    (await db.book.create({
    data: {
      title: merged.title,
      authors: JSON.stringify(merged.authors),
      isbn13: merged.isbn13,
      coverUrl: merged.coverUrl,
      description: merged.description,
      pageCount: merged.pageCount,
      publishedYear: merged.publishedYear,
    },
  }));
  for (const s of Object.values(merged.sources)) {
    if (!s) continue;
    await db.externalRef.create({
      data: {
        bookId: book.id,
        provider: s.provider,
        externalId: s.externalId,
        rating: s.rating,
        ratingsCount: s.ratingsCount,
      },
    });
  }
  // Fiche reprise: elle gagne l'ISBN qui lui manquait, pour que /book/isbn_… ouvre bien celle-ci.
  if (sameWork && !sameWork.isbn13 && merged.isbn13) {
    return db.book.update({ where: { id: sameWork.id }, data: { isbn13: merged.isbn13 } });
  }
  return book;
}

async function statusShelf(userId: string, status: Status, client: DbClient) {
  const found = await client.shelf.findFirst({ where: { userId, kind: status } });
  return (
    found ??
    client.shelf.create({ data: { userId, kind: status, name: STATUS_NAME[status] } })
  );
}

export async function setStatus(userId: string, bookId: string, status: Status | null, client: DbClient = db) {
  await client.shelfItem.deleteMany({
    where: { bookId, shelf: { userId, kind: { in: STATUSES } } },
  });
  if (status) {
    const shelf = await statusShelf(userId, status, client);
    await client.shelfItem.create({ data: { shelfId: shelf.id, bookId } });
  }

  const book = await client.book.findUniqueOrThrow({ where: { id: bookId } });
  const prev = await client.readingProgress.findUnique({ where: { userId_bookId: { userId, bookId } } });
  const now = new Date();

  if (status === "reading") {
    await client.readingProgress.upsert({
      where: { userId_bookId: { userId, bookId } },
      create: { userId, bookId, startedAt: now },
      update: { startedAt: prev?.startedAt ?? now, finishedAt: null },
    });
  } else if (status === "read") {
    await client.readingProgress.upsert({
      where: { userId_bookId: { userId, bookId } },
      create: { userId, bookId, percent: 100, currentPage: book.pageCount ?? 0, startedAt: now, finishedAt: now },
      update: {
        percent: 100,
        currentPage: book.pageCount ?? prev?.currentPage ?? 0,
        startedAt: prev?.startedAt ?? now,
        finishedAt: now,
      },
    });
  }
}

/** Retourne le nouveau statut si la progression l'a changé, sinon null. */
export async function setProgress(
  userId: string,
  bookId: string,
  input: { currentPage?: number; percent?: number },
): Promise<Status | null> {
  const book = await db.book.findUniqueOrThrow({ where: { id: bookId } });
  const p = computeProgress(input, book.pageCount);
  const state = await getState(userId, bookId);
  // Mettre à jour la progression d'un livre «à lire» ou nouveau le passe en cours.
  const started = state.status !== "reading" && state.status !== "read";
  if (started) await setStatus(userId, bookId, "reading");
  await db.readingProgress.upsert({
    where: { userId_bookId: { userId, bookId } },
    create: { userId, bookId, currentPage: p.currentPage, percent: p.percent },
    update: { currentPage: p.currentPage, percent: p.percent },
  });
  return started ? "reading" : null;
}

/** Les noms des étagères de statut sont réservés: une liste «Lus» ne doit pas se confondre avec le statut. */
export function listName(name: string): string {
  const reserved = Object.values(STATUS_NAME).some((n) => n.toLowerCase() === name.trim().toLowerCase());
  return reserved ? `${name.trim()} (liste)` : name;
}

export async function createList(userId: string, name: string, client: DbClient = db) {
  const safe = listName(name);
  return client.shelf.upsert({
    where: { userId_name: { userId, name: safe } },
    create: { userId, name: safe, kind: "custom" },
    update: {},
  });
}

async function ownCustomShelf(userId: string, shelfId: string, client: DbClient = db) {
  return client.shelf.findFirst({ where: { id: shelfId, userId, kind: "custom" } });
}

export async function addToList(userId: string, shelfId: string, bookId: string, client: DbClient = db) {
  if (!(await ownCustomShelf(userId, shelfId, client))) throw new Error("Liste introuvable");
  await client.shelfItem.upsert({
    where: { shelfId_bookId: { shelfId, bookId } },
    create: { shelfId, bookId },
    update: {},
  });
}

export async function removeFromList(userId: string, shelfId: string, bookId: string, client: DbClient = db) {
  if (!(await ownCustomShelf(userId, shelfId, client))) throw new Error("Liste introuvable");
  await client.shelfItem.deleteMany({ where: { shelfId, bookId } });
}

export async function deleteList(userId: string, shelfId: string) {
  if (!(await ownCustomShelf(userId, shelfId))) throw new Error("Liste introuvable");
  await db.shelf.delete({ where: { id: shelfId } });
}

export async function getState(userId: string, bookId: string, client: DbClient = db): Promise<LibraryState> {
  const [book, items, progress] = await Promise.all([
    client.book.findUnique({ where: { id: bookId } }),
    client.shelfItem.findMany({ where: { bookId, shelf: { userId } }, include: { shelf: true } }),
    client.readingProgress.findUnique({ where: { userId_bookId: { userId, bookId } } }),
  ]);
  const status = (items.find((i) => STATUSES.includes(i.shelf.kind as Status))?.shelf.kind ?? null) as Status | null;
  return {
    bookId,
    status,
    progress: progress ? { currentPage: progress.currentPage, percent: progress.percent } : null,
    pageCount: book?.pageCount ?? null,
    listIds: items.filter((i) => i.shelf.kind === "custom").map((i) => i.shelfId),
  };
}

/** État pour une référence (sans créer le livre en base). */
export async function getStateByRef(userId: string, ref: string): Promise<LibraryState> {
  const book = await findBook(ref);
  return book ? getState(userId, book.id) : EMPTY_STATE;
}

/** État pour un livre fusionné: cherche sous son id puis sous la référence de chaque source. */
export async function getStateForMerged(userId: string, merged: MergedBook): Promise<LibraryState> {
  const refs = [
    merged.id,
    ...Object.values(merged.sources).flatMap((s) =>
      s && s.provider in PREFIX ? [`${PREFIX[s.provider as keyof typeof PREFIX]}_${s.externalId}`] : [],
    ),
  ];
  for (const r of refs) {
    const book = await findBook(r);
    if (book) return getState(userId, book.id);
  }
  return EMPTY_STATE;
}

export async function customLists(userId: string) {
  return db.shelf.findMany({
    where: { userId, kind: "custom" },
    select: { id: true, name: true },
    orderBy: { createdAt: "asc" },
  });
}

/** Lien vers la fiche d'un livre de la bibliothèque. */
export async function bookHref(bookId: string): Promise<string> {
  const b = await db.book.findUniqueOrThrow({ where: { id: bookId }, include: { externalRefs: true } });
  return bookHrefSync(b);
}

function firstAuthor(json: string): string {
  try {
    return (JSON.parse(json) as string[])[0] ?? "";
  } catch {
    return "";
  }
}

export function bookHrefSync(b: Book & { externalRefs?: { provider: string; externalId: string }[] }) {
  if (b.isbn13) return `/book/isbn_${b.isbn13}`;
  const r = b.externalRefs?.find((x) => x.provider === "googlebooks") ?? b.externalRefs?.[0];
  // Livre sans ISBN ni référence Open Library/Google (ex. import Goodreads): on relance une recherche.
  if (!r || (r.provider !== "openlibrary" && r.provider !== "googlebooks")) {
    return `/?q=${encodeURIComponent(`${b.title} ${firstAuthor(b.authors)}`.trim())}`;
  }
  const p = r.provider === "openlibrary" ? "ol" : "gb";
  return `/book/${p}_${r.externalId}`;
}
