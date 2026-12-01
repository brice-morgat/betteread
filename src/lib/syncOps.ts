import { db } from "./db";
import { APPSYNC_URL } from "./goodreadsApi";
import type { Status } from "./library";

/**
 * Écriture vers Goodreads. Principe: BetterRead tient une file de changements; c'est le favori, dans le navigateur
 * de l'utilisateur (déjà connecté), qui les exécute avec SES jetons. Le serveur ne détient jamais de session Goodreads.
 */


export const SHELF_NAME: Record<Status, string> = {
  "to-read": "to-read",
  reading: "currently-reading",
  read: "read",
};

const SHELVE_MUTATION = `mutation ShelveBook($input: ShelveBookInput!) {
  shelveBook(input: $input) {
    shelving { legacyId id shelf { name displayName } }
  }
}`;

export interface GraphqlRequest {
  id: string;
  url: string;
  method: "POST";
  body: { operationName: string; variables: unknown; query: string };
}

export function buildShelveRequest(opId: string, kcaId: string, shelfName: string): GraphqlRequest {
  return {
    id: opId,
    url: APPSYNC_URL,
    method: "POST",
    body: { operationName: "ShelveBook", variables: { input: { id: kcaId, shelfName } }, query: SHELVE_MUTATION },
  };
}

export type OpOutcome =
  | { state: "done" }
  | { state: "retry"; error: string } // problème temporaire: on garde l'opération
  | { state: "failed"; error: string }; // refus définitif: on arrête

/** Interprète la réponse de Goodreads. Ne considère «fait» que si l'étagère renvoyée est bien celle demandée. */
export function verifyShelveResult(status: number, body: string, expectedShelf: string): OpOutcome {
  if (status === 0 || status === 429 || status >= 500) {
    return { state: "retry", error: `Goodreads indisponible (code ${status || "réseau"})` };
  }
  if (status === 401 || status === 403) {
    return { state: "retry", error: `Session Goodreads refusée (code ${status}): rouvrez Goodreads puis relancez le favori` };
  }
  let json: { data?: { shelveBook?: { shelving?: { shelf?: { name?: string } } } }; errors?: { message?: string }[] };
  try {
    json = JSON.parse(body);
  } catch {
    return { state: "failed", error: `Réponse illisible de Goodreads (code ${status})` };
  }
  if (json.errors?.length) {
    return { state: "failed", error: json.errors[0]?.message?.slice(0, 200) ?? "Erreur Goodreads" };
  }
  const got = json.data?.shelveBook?.shelving?.shelf?.name;
  if (got === expectedShelf) return { state: "done" };
  return { state: "failed", error: `Réponse inattendue (étagère «${got ?? "?"}» au lieu de «${expectedShelf}»)` };
}

/** Met un changement de statut en file, seulement si l'utilisateur a activé l'écriture vers Goodreads. */
export async function enqueueShelve(userId: string, bookId: string, status: Status | null): Promise<boolean> {
  if (!status) return false; // retirer un livre de toutes les étagères n'est pas répercuté
  const link = await db.syncLink.findUnique({ where: { userId_provider: { userId, provider: "goodreads" } } });
  if (!link?.tokenHash || !link.writeEnabled) return false;

  // Le dernier changement l'emporte: un statut encore en attente pour ce livre est remplacé.
  await db.syncOp.deleteMany({ where: { userId, bookId, kind: "shelve", status: "pending" } });
  await db.syncOp.create({
    data: { userId, bookId, kind: "shelve", payload: JSON.stringify({ shelfName: SHELF_NAME[status] }) },
  });
  return true;
}

/** Page Goodreads à ouvrir pour envoyer un changement: la fiche du livre si on la connaît, sinon l'accueil. */
export async function syncPageFor(bookId: string): Promise<string> {
  const gr = await db.externalRef.findFirst({ where: { bookId, provider: "goodreads" } });
  return gr ? `https://www.goodreads.com/book/show/${gr.externalId}` : "https://www.goodreads.com/";
}

export interface PendingWork {
  /** Pages Goodreads à ouvrir et renvoyer d'abord (pour apprendre l'identifiant interne du livre). */
  needPages: string[];
  requests: GraphqlRequest[];
  /** Une page Goodreads (de type Next.js) d'où lire un jeton de session frais. */
  jwtPage: string | null;
  /** Adresse de toute la bibliothèque (toutes étagères), pour la synchro complète. */
  listUrl: string;
}

export async function pendingWork(userId: string): Promise<PendingWork> {
  const link = await db.syncLink.findUnique({ where: { userId_provider: { userId, provider: "goodreads" } } });
  // Sans identifiant connu, Goodreads redirige «/review/list» vers l'étagère de l'utilisateur connecté.
  const listUrl = `https://www.goodreads.com/review/list${link?.goodreadsUserId ? `/${link.goodreadsUserId}` : ""}?shelf=all&per_page=100&sort=date_added&order=d`;
  const empty: PendingWork = { needPages: [], requests: [], jwtPage: null, listUrl };
  if (!link?.writeEnabled) return empty;

  const ops = await db.syncOp.findMany({
    where: { userId, status: "pending", kind: "shelve" },
    include: { book: { include: { externalRefs: true } } },
    orderBy: { createdAt: "asc" },
    take: 25,
  });

  const work: PendingWork = { ...empty };
  for (const op of ops) {
    const gr = op.book.externalRefs.find((r) => r.provider === "goodreads");
    const { shelfName } = JSON.parse(op.payload) as { shelfName: string };

    if (gr?.apiId) {
      work.requests.push(buildShelveRequest(op.id, gr.apiId, shelfName));
      work.jwtPage ??= `https://www.goodreads.com/book/show/${gr.externalId}`;
    } else if (gr?.externalId) {
      work.needPages.push(`https://www.goodreads.com/book/show/${gr.externalId}`);
    } else if (op.book.isbn13) {
      // Goodreads redirige /book/isbn/<isbn> vers la fiche du livre.
      work.needPages.push(`https://www.goodreads.com/book/isbn/${op.book.isbn13}`);
    } else {
      await db.syncOp.update({
        where: { id: op.id },
        data: { status: "failed", error: "Livre introuvable sur Goodreads (ni identifiant ni ISBN)" },
      });
    }
  }
  work.needPages = [...new Set(work.needPages)];
  return work;
}

export interface OpResult {
  id: string;
  status: number;
  body: string;
}

export async function recordResults(userId: string, results: OpResult[]) {
  const summary = { done: 0, failed: 0, retry: 0 };
  for (const r of results) {
    const op = await db.syncOp.findFirst({ where: { id: r.id, userId, status: "pending" } });
    if (!op) continue;
    const { shelfName } = JSON.parse(op.payload) as { shelfName: string };
    const outcome = verifyShelveResult(r.status, r.body, shelfName);
    if (outcome.state === "done") {
      await db.syncOp.update({ where: { id: op.id }, data: { status: "done", error: null } });
      summary.done++;
    } else if (outcome.state === "failed") {
      await db.syncOp.update({ where: { id: op.id }, data: { status: "failed", error: outcome.error } });
      summary.failed++;
    } else {
      await db.syncOp.update({ where: { id: op.id }, data: { error: outcome.error } });
      summary.retry++;
    }
  }
  return summary;
}

export async function opCounts(userId: string) {
  const [pending, failed] = await Promise.all([
    db.syncOp.count({ where: { userId, status: "pending" } }),
    db.syncOp.count({ where: { userId, status: "failed" } }),
  ]);
  return { pending, failed };
}
