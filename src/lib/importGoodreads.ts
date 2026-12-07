import { enrichBareBook } from "./bookEnrich";
import { findSameWork } from "./duplicateBooks";
import type { Book } from "@prisma/client";
import { db, type DbClient } from "./db";
import type { GoodreadsRow } from "./goodreadsCsv";
import { fromDay, planAdditive, planMerge, toDay, toIncoming, type MergePlan, type Snapshot } from "./goodreadsMerge";
import { readSnapshot, writeSnapshot } from "./goodreadsSnapshot";
import { addToList, createList, getState, listName, removeFromList, setStatus, type Status } from "./library";
import { createNote, getReview, saveReview } from "./notes";

export interface ImportSummary {
  total: number;
  booksCreated: number;
  booksMatched: number;
  statusSet: number;
  statusUpdated: number; // statut local remplacé par celui de Goodreads
  statusKept: number; // le livre avait déjà un statut ici: on ne l'écrase pas
  listsAdded: number;
  listsRemoved: number; // livre retiré d'une liste parce qu'il a quitté l'étagère sur Goodreads
  detailsUpdated: number; // notes et dates changées sur Goodreads seulement, reprises ici
  conflicts: number; // champs modifiés des deux côtés: valeur locale conservée
  reviewsAdded: number;
  reviewsKept: number;
  notesAdded: number;
  errors: { title: string; message: string }[];
}

/** Un changement fait ici n'a pas encore été envoyé à Goodreads: il ne doit pas être écrasé par la lecture. */
const hasPendingOp = async (tx: DbClient, userId: string, bookId: string, kind: "shelve" | "rate" = "shelve") =>
  (await tx.syncOp.count({ where: { userId, bookId, status: "pending", kind } })) > 0;

const coverFor = (isbn13?: string) =>
  isbn13 ? `https://covers.openlibrary.org/b/isbn/${isbn13}-L.jpg?default=false` : null;

async function findOrCreateBook(tx: DbClient, row: GoodreadsRow): Promise<{ book: Book; created: boolean }> {
  let book: Book | null = null;

  if (row.goodreadsId) {
    const ref = await tx.externalRef.findUnique({
      where: { provider_externalId: { provider: "goodreads", externalId: row.goodreadsId } },
      include: { book: true },
    });
    book = ref?.book ?? null;
  }
  if (!book && row.isbn13) book = await tx.book.findUnique({ where: { isbn13: row.isbn13 } });
  // La liste Goodreads omet souvent l'ISBN: même titre et même auteur = même livre.
  if (!book) book = await findSameWork({ title: row.title, authors: row.authors }, tx);

  let created = false;
  if (!book) {
    book = await tx.book.create({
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
    const fill: Partial<Pick<Book, "isbn13" | "description" | "coverUrl" | "pageCount" | "publishedYear">> = {};
    if (!book.isbn13 && row.isbn13) fill.isbn13 = row.isbn13;
    if (!book.description && row.description) fill.description = row.description;
    if (!book.coverUrl && (row.coverUrl ?? coverFor(row.isbn13))) fill.coverUrl = row.coverUrl ?? coverFor(row.isbn13);
    if (!book.pageCount && row.pageCount) fill.pageCount = row.pageCount;
    if (!book.publishedYear && row.year) fill.publishedYear = row.year;
    if (Object.keys(fill).length) book = await tx.book.update({ where: { id: book.id }, data: fill });
  }

  if (row.goodreadsId) {
    await tx.externalRef.upsert({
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

interface ImportOptions {
  /** Étagère Goodreads lue en direct: les changements faits là-bas sont repris. Sinon (CSV), ajouts seulement. */
  live?: boolean;
  /**
   * Fiche livre: rien ne prouve qu'elle montre le compte de l'utilisateur (un proche connecté au sien, par exemple).
   * Ajouts seulement, et aucune valeur n'est retenue comme référence pour les synchros suivantes.
   */
  bookPage?: boolean;
  /** Livre jamais vu et classé autrement ici: Goodreads l'emporte (écriture activée). */
  goodreadsWins?: boolean;
}

const readProgress = (tx: DbClient, userId: string, bookId: string) =>
  tx.readingProgress.findUnique({ where: { userId_bookId: { userId, bookId } } });

/** Statut et dates de lecture d'un livre. `current` et `before`: l'état d'ici avant toute écriture. */
async function importReading(
  tx: DbClient,
  userId: string,
  bookId: string,
  row: GoodreadsRow,
  plan: MergePlan,
  base: Snapshot | null,
  current: Status | null,
  before: Awaited<ReturnType<typeof readProgress>>,
  opts: ImportOptions,
  s: ImportSummary,
) {
  const { decisions } = plan;
  const incoming = toIncoming(row);
  let status = current;

  if (row.status && current !== row.status) {
    const replace =
      decisions.status === "apply" ||
      (decisions.status === "first" &&
        (current === null || (!!opts.goodreadsWins && !base?.keepLocal && !(await hasPendingOp(tx, userId, bookId)))));
    if (replace) {
      await setStatus(userId, bookId, row.status, tx);
      status = row.status;
      if (current === null) s.statusSet++;
      else s.statusUpdated++;
    } else s.statusKept++;
  }
  const statusChanged = status !== current;

  // setStatus date à «maintenant», mais une importation ne dit pas «aujourd'hui»: après un changement de statut,
  // chaque date est reposée ci-dessous (celle d'ici, sinon celle de Goodreads, sinon aucune).
  const patch: { startedAt?: Date | null; finishedAt?: Date | null } = {};
  for (const [field, key] of [["dateStarted", "startedAt"], ["dateRead", "finishedAt"]] as const) {
    const decision = decisions[field];
    const seen = fromDay(incoming[field]);
    const kept = before?.[key] ?? null;

    if (key === "finishedAt" && status !== "read") {
      // Une date de fin n'a pas de sens sur un livre qui n'est pas «lu» ici: celle de Goodreads n'est pas reprise.
      if (decision === "apply" && !seen) patch[key] = null;
      // Relecture: setStatus a vidé la date. Elle revient si elle doit rester (conflit, retrait non suivi, fiche livre).
      else if (statusChanged && (decision === "conflict" || opts.bookPage)) patch[key] = kept;
      continue;
    }
    if (decision === "apply") {
      patch[key] = seen;
      s.detailsUpdated++;
    } else if (statusChanged) {
      patch[key] = kept ?? (decision === "conflict" ? null : seen);
    } else if (decision === "first" && seen && !kept && row.status === status) {
      patch[key] = seen; // date manquante ici, vue pour la première fois
    }
  }
  // Fin connue sans début (CSV): date d'ajout.
  if (!opts.live && statusChanged && current === null && status === "read" && row.dateRead) {
    patch.startedAt ||= row.dateAdded ?? row.dateRead;
  }

  if (!Object.keys(patch).length) return;
  // Pas de ligne de progression créée seulement pour y écrire du vide.
  if (patch.startedAt || patch.finishedAt || (await readProgress(tx, userId, bookId))) {
    await tx.readingProgress.upsert({
      where: { userId_bookId: { userId, bookId } },
      create: { userId, bookId, ...patch },
      update: patch,
    });
  }
}

/** Note et texte d'avis. Un texte écrit ici n'est jamais remplacé ni effacé. */
async function importReview(
  tx: DbClient,
  userId: string,
  bookId: string,
  row: GoodreadsRow,
  plan: MergePlan,
  base: Snapshot | null,
  opts: ImportOptions,
  s: ImportSummary,
) {
  const decision = plan.decisions.rating;
  const review = await getReview(userId, bookId, tx);
  if (!review) {
    const rating = decision === "first" || decision === "apply" ? row.rating : null;
    // Un avis supprimé ici ne revient pas à chaque synchro (un fichier CSV, lui, le reprend).
    const content = (opts.live || opts.bookPage) && base?.reviewSeen ? "" : row.review;
    if (rating !== null || content) {
      await saveReview(userId, bookId, { rating, content }, tx);
      s.reviewsAdded++;
    }
  } else if (decision === "apply") {
    // Seule la note change. Retrait suivi (`removals`) et sans texte ici: saveReview supprime l'avis vide.
    await saveReview(userId, bookId, { rating: row.rating, content: review.content }, tx);
    s.detailsUpdated++;
  } else if (row.rating !== null || row.review) s.reviewsKept++;
}

/** Liste personnalisée de ce nom qui contient le livre. */
const listWith = (tx: DbClient, userId: string, bookId: string, name: string) =>
  tx.shelf.findFirst({ where: { userId, kind: "custom", name: listName(name), items: { some: { bookId } } } });

/** Étagères personnalisées → listes. Tient aussi à jour `plan.conflicts.lists` (retraits non appliqués). */
async function importShelves(
  tx: DbClient,
  userId: string,
  bookId: string,
  row: GoodreadsRow,
  plan: MergePlan,
  opts: ImportOptions,
  s: ImportSummary,
) {
  for (const name of plan.addShelves) {
    const list = await createList(userId, name, tx, { source: "goodreads" });
    await addToList(userId, list.id, bookId, tx);
    s.listsAdded++;
  }
  for (const name of plan.removeShelves) {
    const list = await listWith(tx, userId, bookId, name);
    if (!list) continue; // déjà retiré ici
    await removeFromList(userId, list.id, bookId, tx);
    s.listsRemoved++;
  }
  if (!opts.live) return;

  // Le signalement reste tant que le livre est dans la liste ici et pas sur Goodreads.
  const before = plan.conflicts.lists;
  const names: string[] = [];
  for (const name of new Set([...(before?.names ?? []), ...plan.blockedShelves])) {
    if (!row.customShelves.includes(name) && (await listWith(tx, userId, bookId, name))) names.push(name);
  }
  if (plan.blockedShelves.some((n) => names.includes(n))) s.conflicts++;
  if (names.length) {
    plan.conflicts.lists = { names, local: names.join(", "), goodreads: null, at: before?.at ?? new Date().toISOString() };
  } else delete plan.conflicts.lists;
}

const emptySummary = (total = 0): ImportSummary => ({
  total,
  booksCreated: 0,
  booksMatched: 0,
  statusSet: 0,
  statusUpdated: 0,
  statusKept: 0,
  listsAdded: 0,
  listsRemoved: 0,
  detailsUpdated: 0,
  conflicts: 0,
  reviewsAdded: 0,
  reviewsKept: 0,
  notesAdded: 0,
  errors: [],
});

/** Une ligne, dans une transaction: tout est écrit (valeurs et référence) ou rien. Retourne ses compteurs. */
async function importRow(tx: DbClient, userId: string, row: GoodreadsRow, opts: ImportOptions): Promise<ImportSummary & { bookId: string }> {
  const s = emptySummary();
  const { book, created } = await findOrCreateBook(tx, row);
  if (created) s.booksCreated++;
  else s.booksMatched++;

  // Tout est lu avant la moindre écriture: setStatus modifie les dates.
  const { base, conflicts } = await readSnapshot(userId, book.id, tx);
  const { status } = await getState(userId, book.id, tx);
  const progress = await readProgress(tx, userId, book.id);
  const incoming = toIncoming(row);
  const plan = opts.live
    ? planMerge({
        base,
        conflicts,
        incoming,
        local: {
          status,
          rating: (await getReview(userId, book.id, tx))?.rating ?? null,
          dateStarted: toDay(progress?.startedAt),
          dateRead: toDay(progress?.finishedAt),
        },
        statusLocked: await hasPendingOp(tx, userId, book.id),
        ratingLocked: await hasPendingOp(tx, userId, book.id, "rate"),
        // Désactivé par défaut: la lecture des retraits n'a pas été vérifiée sur de vraies pages.
        removals: process.env.GOODREADS_SYNC_REMOVALS === "true",
      })
    : planAdditive({ base, conflicts, incoming });

  await importReading(tx, userId, book.id, row, plan, base, status, progress, opts, s);
  await importShelves(tx, userId, book.id, row, plan, opts, s);
  await importReview(tx, userId, book.id, row, plan, base, opts, s);

  // Notes privées Goodreads → note de lecture (identifiant stable: pas de doublon)
  if (row.privateNotes) {
    const clientId = `gr:${userId}:${row.goodreadsId || book.id}`;
    const before = await tx.readingNote.findUnique({ where: { clientId } });
    if (!before) {
      await createNote(userId, book.id, { content: row.privateNotes, isQuote: false, clientId }, tx);
      s.notesAdded++;
    }
  }

  if (!opts.bookPage) await writeSnapshot(userId, book.id, plan.snapshot, plan.conflicts, tx);
  // Fiche livre: seul le fait qu'un avis a été reçu est retenu, aucune valeur.
  else if (row.review && !base?.reviewSeen) {
    await writeSnapshot(userId, book.id, { ...base, reviewSeen: true }, conflicts, tx);
  }
  s.conflicts += Object.values(plan.decisions).filter((d) => d === "conflict").length;
  return { ...s, bookId: book.id };
}

/** Import idempotent: relancer la même source ne crée aucun doublon. Les règles de fusion sont dans goodreadsMerge.ts. */
export async function importGoodreadsRows(
  userId: string,
  rows: GoodreadsRow[],
  opts: ImportOptions = {},
): Promise<ImportSummary> {
  const s = emptySummary(rows.length);

  for (const row of rows) {
    try {
      const done = await db.$transaction((tx) => importRow(tx, userId, row, opts), { maxWait: 10_000, timeout: 20_000 });
      // Compteurs ajoutés seulement si la transaction a abouti.
      for (const key of Object.keys(done) as (keyof ImportSummary)[]) {
        if (key !== "total" && key !== "errors" && key in s) s[key] += done[key];
      }
      // Hors transaction (appel réseau possible): un livre sans ISBN ni référence est rapproché du catalogue.
      // Jamais en test (pas de réseau là-bas): bookEnrich.test.ts exerce enrichBareBook directement.
      if (!process.env.VITEST) await enrichBareBook(done.bookId).catch(() => {});
    } catch (e) {
      if (s.errors.length < 20) {
        s.errors.push({ title: row.title, message: e instanceof Error ? e.message : "Erreur" });
      }
    }
  }
  return s;
}
