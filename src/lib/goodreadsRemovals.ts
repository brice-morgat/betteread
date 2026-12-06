/**
 * Livres disparus de la bibliothèque Goodreads. À n'appeler qu'après une lecture COMPLÈTE de celle-ci.
 * Seul le statut est retiré ici: notes de lecture, avis, progression et listes restent.
 */
import { db } from "./db";
import type { Snapshot } from "./goodreadsMerge";
import { parseJson, writeSnapshot } from "./goodreadsSnapshot";
import { getState, setStatus } from "./library";

/** Au-delà, une disparition massive ressemble plus à une lecture anormale qu'à des retraits voulus. */
const MANY = 5;

export async function applyRemovals(userId: string, present: Set<string>) {
  const result = { removed: 0, conflicts: 0, held: 0 };
  const [snapshots, pending] = await Promise.all([
    db.goodreadsSnapshot.findMany({ where: { userId }, include: { book: { include: { externalRefs: true } } } }),
    db.syncOp.findMany({ where: { userId, status: "pending" }, select: { bookId: true } }),
  ]);
  const waiting = new Set(pending.map((op) => op.bookId));
  // Seuls les livres déjà vus classés chez Goodreads peuvent en avoir été retirés.
  const tracked = snapshots.flatMap((row) => {
    const data = parseJson<Snapshot>(row.data);
    return data?.status ? [{ row, data }] : [];
  });
  const gone = tracked.filter(({ row }) => {
    const ids = row.book.externalRefs.filter((r) => r.provider === "goodreads").map((r) => r.externalId);
    return ids.length > 0 && !ids.some((id) => present.has(id)) && !waiting.has(row.bookId);
  });
  if (gone.length > MANY && gone.length > tracked.length / 2) return { ...result, held: gone.length };

  for (const { row, data } of gone) {
    await db.$transaction(async (tx) => {
      const { status } = await getState(userId, row.bookId, tx);
      // Reclassé ici depuis la dernière lecture: on garde, et on le signale.
      const kept = status !== null && status !== data.status;
      if (status !== null && !kept) {
        await setStatus(userId, row.bookId, null, tx);
        result.removed++;
      }
      if (kept) result.conflicts++;
      // Note et dates redeviennent «jamais vues»: un retour sur Goodreads sera traité avec prudence.
      await writeSnapshot(
        userId,
        row.bookId,
        { status: null, ...(data.reviewSeen ? { reviewSeen: true } : {}) },
        kept ? { status: { local: status, goodreads: null, at: new Date().toISOString() } } : {},
        tx,
      );
    });
  }
  return result;
}
