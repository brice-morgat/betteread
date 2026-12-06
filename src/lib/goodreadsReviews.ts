/**
 * Texte de l'avis entre Goodreads et BetterRead, par le serveur.
 *  - Lecture: quelques avis par synchro (la page d'édition de chaque livre est une requête de plus), les plus anciens
 *    d'abord. Fusion à trois voies avec le dernier texte vu chez Goodreads.
 *  - Envoi: jamais sur un texte Goodreads jamais vu ou modifié depuis; relu ensuite pour être sûr qu'il est enregistré.
 */
import { toGoodreadsText } from "./spoilers";
import { db } from "./db";
import { buildReviewSubmit, chunkPaths, findActionId, parseEditPage, sameText, submitConfirmed } from "./goodreadsEdit";
import type { GoodreadsClient } from "./goodreadsClient";
import { planReviewText, type Snapshot } from "./goodreadsMerge";
import { parseJson, readSnapshot, rememberReviewText, writeSnapshot } from "./goodreadsSnapshot";
import { getReview, saveReview } from "./notes";

/** Cadences: à l'ouverture de l'application (discret) et au bouton «Synchroniser» (demandé, donc plus complet). */
export const REVIEW_AUTO = { max: 3, recheckMs: 60 * 60 * 1000 };
export const REVIEW_MANUAL = { max: 10, recheckMs: 60 * 1000 };
const ACTION = "submitReviewFormAction";

const editPath = (grId: string) => `/review/edit/${grId}`;

/** Identifiant de la Server Action de sauvegarde: change à chaque version du site, donc retenu par jeu de scripts. */
const actionCache = new Map<string, string>();

async function saveActionId(client: GoodreadsClient, html: string, pause: () => Promise<unknown>): Promise<string | null> {
  const paths = chunkPaths(html);
  const key = paths.join("|");
  const known = actionCache.get(key);
  if (known) return known;
  // Le script de la page d'édition d'abord.
  for (const path of [...paths].sort((a, b) => Number(b.includes("/review/edit/")) - Number(a.includes("/review/edit/")))) {
    await pause();
    const source = await client.asset(path);
    const id = source ? findActionId(source, ACTION) : null;
    if (id) {
      actionCache.set(key, id);
      return id;
    }
  }
  return null;
}

export type ReviewOutcome = { state: "done" } | { state: "failed"; error: string };

/** Envoie le texte, puis le relit. `onShelf`: le livre est (ou vient d'être mis) sur l'étagère de l'utilisateur. */
export async function pushReview(
  userId: string,
  bookId: string,
  client: GoodreadsClient,
  grId: string,
  text: string,
  onShelf: boolean,
  pause: () => Promise<unknown>,
): Promise<ReviewOutcome> {
  const fail = (error: string): ReviewOutcome => ({ state: "failed", error });
  if (!onShelf) return fail("Le livre n'est pas encore sur votre étagère Goodreads: envoyez d'abord son statut.");

  const page = await client.get(editPath(grId));
  const state = page.status === 200 ? parseEditPage(page.html) : null;
  if (!state) return fail("Page d'avis Goodreads non reconnue: rien n'a été envoyé.");

  if (sameText(state.reviewText, text)) {
    await rememberReviewText(userId, bookId, state.reviewText);
    return { state: "done" };
  }
  // Jamais d'écrasement d'un texte que BetterRead n'a pas vu: il est signalé dans les Réglages.
  const { base, conflicts } = await readSnapshot(userId, bookId);
  if (state.reviewText && !(base?.review !== undefined && sameText(state.reviewText, base.review))) {
    conflicts.review = { local: text, goodreads: state.reviewText, at: new Date().toISOString() };
    await writeSnapshot(userId, bookId, { ...base, review: state.reviewText, reviewAt: new Date().toISOString() }, conflicts);
    return fail("Goodreads a un autre avis pour ce livre: il n'a pas été remplacé (voir les conflits).");
  }

  const actionId = await saveActionId(client, page.html, pause);
  if (!actionId) return fail("Identifiant de sauvegarde Goodreads introuvable: rien n'a été envoyé.");
  await pause();
  const { body, headers } = buildReviewSubmit(state, grId, actionId, { text: toGoodreadsText(text) });
  const res = await client.action(editPath(grId), headers, body);
  if (res.status !== 200 || !submitConfirmed(res.body)) return fail(`Goodreads n'a pas confirmé l'enregistrement (code ${res.status}).`);

  await pause();
  const after = await client.get(editPath(grId));
  const saved = after.status === 200 ? parseEditPage(after.html) : null;
  if (!saved || !sameText(saved.reviewText, text)) return fail("Envoyé, mais Goodreads n'affiche pas ce texte.");
  await rememberReviewText(userId, bookId, saved.reviewText);
  return { state: "done" };
}

/** Lit au plus `max` avis (les moins récemment vus). `present`: identifiants des livres de la bibliothèque Goodreads. */
export async function pullReviews(
  userId: string,
  client: GoodreadsClient,
  present: Set<string>,
  pause: () => Promise<unknown>,
  { max, recheckMs } = REVIEW_AUTO,
  now = new Date(),
): Promise<{ checked: number; applied: number; conflicts: number }> {
  const result = { checked: 0, applied: 0, conflicts: 0 };
  const [snapshots, pending] = await Promise.all([
    db.goodreadsSnapshot.findMany({ where: { userId }, include: { book: { include: { externalRefs: true } } } }),
    db.syncOp.findMany({ where: { userId, status: "pending", kind: "review" }, select: { bookId: true } }),
  ]);
  const waiting = new Set(pending.map((p) => p.bookId));
  const due = snapshots
    .flatMap((row) => {
      const data = parseJson<Snapshot>(row.data);
      const grId = row.book.externalRefs.find((r) => r.provider === "goodreads" && present.has(r.externalId))?.externalId;
      const recent = data?.reviewAt && now.getTime() - Date.parse(data.reviewAt) < recheckMs;
      return data?.status && grId && !recent && !waiting.has(row.bookId) ? [{ row, data, grId }] : [];
    })
    .sort((a, b) => Date.parse(a.data.reviewAt ?? "0") - Date.parse(b.data.reviewAt ?? "0"))
    .slice(0, max);

  for (const { row, data, grId } of due) {
    await pause();
    const page = await client.get(editPath(grId));
    const state = page.status === 200 ? parseEditPage(page.html) : null;
    result.checked++;
    if (!state) {
      // Pas de nouvel essai avant le prochain délai: une page inattendue ne doit pas être redemandée sans cesse.
      await writeSnapshot(userId, row.bookId, { ...data, reviewAt: now.toISOString() }, parseJson(row.conflicts) ?? {});
      continue;
    }
    await db.$transaction(async (tx) => {
      const { base, conflicts } = await readSnapshot(userId, row.bookId, tx);
      const review = await getReview(userId, row.bookId, tx);
      const plan = planReviewText({
        base: base?.review,
        local: review?.content ?? "",
        incoming: state.reviewText,
        locked: false,
        emptyIsReliable: state.reviewKnown,
        now,
      });
      if (plan.apply) {
        await saveReview(userId, row.bookId, { rating: review?.rating ?? null, content: plan.text }, tx);
        result.applied++;
      }
      if (plan.conflict) {
        conflicts.review = plan.conflict;
        result.conflicts++;
      } else delete conflicts.review;
      await writeSnapshot(userId, row.bookId, { ...base, review: plan.base, reviewAt: now.toISOString() }, conflicts, tx);
    });
  }
  return result;
}
