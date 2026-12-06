/** Lecture et écriture en base de la dernière valeur vue chez Goodreads (voir goodreadsMerge.ts). */
import { db, type DbClient } from "./db";
import { pushedMemory, ratedMemory, type Conflicts, type Snapshot, type Values } from "./goodreadsMerge";

export function parseJson<T>(text: string | null | undefined): T | null {
  try {
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    return null; // illisible: traité comme jamais vu (comportement prudent)
  }
}

export async function readSnapshot(userId: string, bookId: string, client: DbClient = db) {
  const row = await client.goodreadsSnapshot.findUnique({ where: { userId_bookId: { userId, bookId } } });
  return { base: parseJson<Snapshot>(row?.data), conflicts: parseJson<Conflicts>(row?.conflicts) ?? {} };
}

export async function writeSnapshot(
  userId: string,
  bookId: string,
  snapshot: Snapshot,
  conflicts: Conflicts,
  client: DbClient = db,
) {
  const data = {
    data: JSON.stringify(snapshot),
    conflicts: Object.keys(conflicts).length ? JSON.stringify(conflicts) : null,
  };
  await client.goodreadsSnapshot.upsert({
    where: { userId_bookId: { userId, bookId } },
    create: { userId, bookId, ...data },
    update: data,
  });
}

/** Goodreads a confirmé un changement envoyé d'ici: c'est désormais la dernière valeur vue chez lui. */
export async function rememberPushedStatus(
  userId: string,
  bookId: string,
  status: NonNullable<Values["status"]>,
  client: DbClient = db,
) {
  const { base, conflicts } = await readSnapshot(userId, bookId, client);
  delete conflicts.status;
  const pushed = pushedMemory(base, status, new Date());
  await writeSnapshot(userId, bookId, { ...base, status, pushed }, conflicts, client);
}

export async function rememberPushedRating(userId: string, bookId: string, rating: number, client: DbClient = db) {
  const { base, conflicts } = await readSnapshot(userId, bookId, client);
  delete conflicts.rating;
  const rated = ratedMemory(base, rating, new Date());
  await writeSnapshot(userId, bookId, { ...base, rating, rated }, conflicts, client);
}

/** Goodreads affiche ce texte d'avis (relu après un envoi): c'est la nouvelle référence. */
export async function rememberReviewText(userId: string, bookId: string, text: string, client: DbClient = db) {
  const { base, conflicts } = await readSnapshot(userId, bookId, client);
  delete conflicts.review;
  await writeSnapshot(userId, bookId, { ...base, review: text, reviewAt: new Date().toISOString() }, conflicts, client);
}

/**
 * Oublie les «anciennes valeurs à ignorer» après un envoi. Elles protègent des pages périmées venues du navigateur;
 * le serveur lit des pages fraîches et ne déclare un envoi fait qu'après l'avoir revu: une ancienne valeur qui
 * réapparaît est alors un vrai changement fait sur Goodreads.
 */
export async function forgetPushMemory(userId: string, client: DbClient = db) {
  const rows = await client.goodreadsSnapshot.findMany({ where: { userId } });
  for (const row of rows) {
    const data = parseJson<Snapshot>(row.data);
    if (!data?.pushed && !data?.rated) continue;
    delete data.pushed;
    delete data.rated;
    await client.goodreadsSnapshot.update({ where: { id: row.id }, data: { data: JSON.stringify(data) } });
  }
}

/**
 * Compte Goodreads changé: les valeurs vues sur l'ancien ne servent plus de référence. Les lignes restent, marquées
 * `keepLocal`, pour que la première lecture du nouveau compte ne remplace rien de ce qui est ici.
 */
export async function resetSnapshots(userId: string, client: DbClient) {
  // En deux écritures groupées (rapide même sur une grande bibliothèque): «un avis a été reçu» reste vrai.
  const seen = { userId, data: { contains: '"reviewSeen":true' } };
  const reset = (data: Snapshot) => ({ data: JSON.stringify(data), conflicts: null });
  await client.goodreadsSnapshot.updateMany({ where: seen, data: reset({ keepLocal: true, reviewSeen: true }) });
  await client.goodreadsSnapshot.updateMany({ where: { userId, NOT: { data: seen.data } }, data: reset({ keepLocal: true }) });
}
