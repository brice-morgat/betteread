/** État de la synchro affiché dans les Réglages. Toutes les fonctions sont limitées aux données de `userId`. */
import { db } from "./db";
import { CONFLICT_KEYS, type Conflict, type ConflictKey, type Conflicts } from "./goodreadsMerge";
import { parseJson, resetSnapshots } from "./goodreadsSnapshot";
import { getState } from "./library";
import { getReview } from "./notes";
import { SHELF_NAME } from "./syncOps";

export interface SyncOpView {
  id: string;
  title: string;
  shelfName: string;
  /** Renseigné pour l'envoi d'une note. */
  rating?: number;
  /** Renseigné pour l'envoi d'une progression. */
  percent?: number;
  /** Envoi du texte de l'avis. */
  review?: boolean;
  status: "pending" | "failed";
  error: string | null;
}

export interface ConflictView extends Conflict {
  id: string;
  title: string;
  field: ConflictKey;
}

export interface SyncStateData {
  ops: SyncOpView[];
  conflicts: ConflictView[];
}

export async function syncState(userId: string): Promise<SyncStateData> {
  const [ops, snapshots] = await Promise.all([
    db.syncOp.findMany({
      where: { userId, status: { in: ["pending", "failed"] } },
      include: { book: { select: { title: true } } },
      orderBy: { createdAt: "asc" },
    }),
    db.goodreadsSnapshot.findMany({
      where: { userId, conflicts: { not: null } },
      include: { book: { select: { title: true } } },
      orderBy: { updatedAt: "desc" },
    }),
  ]);
  return {
    ops: ops.map((op) => ({
      id: op.id,
      title: op.book.title,
      shelfName: parseJson<{ shelfName?: string }>(op.payload)?.shelfName ?? "",
      rating: parseJson<{ rating?: number }>(op.payload)?.rating,
      percent: parseJson<{ percent?: number }>(op.payload)?.percent,
      review: op.kind === "review",
      status: op.status === "failed" ? "failed" : "pending",
      error: op.error,
    })),
    conflicts: snapshots.flatMap((row) => {
      const conflicts = parseJson<Conflicts>(row.conflicts) ?? {};
      return CONFLICT_KEYS.flatMap((field) => {
        const c = conflicts[field];
        return c ? [{ ...c, id: row.id, title: row.book.title, field }] : [];
      });
    }),
  };
}

/** Remet en file un changement refusé. Retourne un message si ce n'est pas possible. */
export async function retryOp(userId: string, opId: string): Promise<string | null> {
  const op = await db.syncOp.findFirst({ where: { id: opId, userId, status: "failed" } });
  if (!op) return "Opération introuvable.";
  const link = await db.syncLink.findUnique({ where: { userId_provider: { userId, provider: "goodreads" } } });
  if (!link?.tokenHash || !link.writeEnabled) return "Activez d'abord l'envoi vers Goodreads.";

  // Ne jamais renvoyer une valeur dépassée.
  const payload = parseJson<{ shelfName?: string; rating?: number; percent?: number; text?: string }>(op.payload);
  let current: boolean;
  if (op.kind === "review") {
    current = ((await getReview(userId, op.bookId))?.content ?? "").trim() === (payload?.text ?? "").trim();
  } else if (op.kind === "progress") {
    current = (await getState(userId, op.bookId)).progress?.percent === payload?.percent;
  } else if (op.kind === "rate") {
    current = (await getReview(userId, op.bookId))?.rating === payload?.rating;
  } else {
    const { status } = await getState(userId, op.bookId);
    current = !!status && SHELF_NAME[status] === payload?.shelfName;
  }
  const newer = await db.syncOp.count({ where: { userId, bookId: op.bookId, kind: op.kind, status: "pending" } });
  if (newer || !current) {
    await db.syncOp.deleteMany({ where: { id: op.id, userId } });
    return `${op.kind === "rate" ? "La note" : op.kind === "progress" ? "La progression" : op.kind === "review" ? "L'avis" : "Le statut"} de ce livre a changé depuis: l'ancienne opération a été retirée.`;
  }
  await db.syncOp.update({ where: { id: op.id }, data: { status: "pending", error: null } });
  return null;
}

/** Abandonne un changement en attente ou refusé. */
export async function dismissOp(userId: string, opId: string) {
  await db.syncOp.deleteMany({ where: { id: opId, userId, status: { in: ["pending", "failed"] } } });
}

/** Masque un conflit: la valeur locale reste telle quelle. */
export async function dismissConflict(userId: string, snapshotId: string, field: ConflictKey) {
  const row = await db.goodreadsSnapshot.findFirst({ where: { id: snapshotId, userId } });
  const conflicts = parseJson<Conflicts>(row?.conflicts);
  if (!row || !conflicts) return;
  delete conflicts[field];
  await db.goodreadsSnapshot.update({
    where: { id: row.id },
    data: { conflicts: Object.keys(conflicts).length ? JSON.stringify(conflicts) : null },
  });
}

/**
 * Confirme le compte Goodreads dont les étagères sont importées. `null` retire la confirmation mais garde le numéro et
 * les valeurs vues: reconfirmer le même compte ne change rien. Un autre numéro repart de zéro sans rien remplacer ici.
 */
export async function saveGoodreadsAccount(userId: string, id: string | null) {
  await db.$transaction(async (tx) => {
    const where = { userId_provider: { userId, provider: "goodreads" } };
    const link = await tx.syncLink.findUnique({ where });
    if (!link) return;
    if (id && link.goodreadsUserId && link.goodreadsUserId !== id) await resetSnapshots(userId, tx);
    await tx.syncLink.update({
      where,
      data: id ? { goodreadsUserId: id, goodreadsUserConfirmed: true } : { goodreadsUserConfirmed: false },
    });
  });
}
