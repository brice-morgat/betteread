import { db } from "./db";
import { APPSYNC_URL } from "./goodreadsApi";
import { rememberPushedRating, rememberPushedStatus } from "./goodreadsSnapshot";
import type { Status } from "./library";

/**
 * Écriture vers Goodreads. BetterRead tient une file de changements. Si l'utilisateur a confié sa session au serveur,
 * celui-ci les envoie (goodreadsServerSync.ts); sinon c'est le favori, dans son navigateur, qui les exécute.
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

// Même forme que celle de la fiche livre Goodreads; `preciseRating` porte les quarts d'étoile.
const RATE_MUTATION = `mutation RateBook($input: RateBookInput!) {
  rateBook(input: $input) {
    review { id rating preciseRating }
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

export function buildRateRequest(opId: string, kcaId: string, rating: number): GraphqlRequest {
  return {
    id: opId,
    url: APPSYNC_URL,
    method: "POST",
    body: { operationName: "RateBook", variables: { input: { id: kcaId, rating } }, query: RATE_MUTATION },
  };
}

export type OpOutcome =
  | { state: "done" }
  | { state: "retry"; error: string } // problème temporaire: on garde l'opération
  | { state: "failed"; error: string }; // refus définitif: on arrête

/** Partie commune: soit une conclusion immédiate (panne, refus), soit les données à vérifier. */
function readResponse<T>(status: number, body: string): { data?: T; outcome?: OpOutcome } {
  const stop = (state: "retry" | "failed", error: string) => ({ outcome: { state, error } });
  if (status === 0 || status === 429 || status >= 500) {
    return stop("retry", `Goodreads indisponible (code ${status || "réseau"})`);
  }
  if (status === 401 || status === 403) {
    return stop("retry", `Session Goodreads refusée (code ${status}): rouvrez Goodreads puis relancez le favori`);
  }
  let json: { data?: T; errors?: { message?: string }[] };
  try {
    json = JSON.parse(body);
  } catch {
    return stop("failed", `Réponse illisible de Goodreads (code ${status})`);
  }
  if (json.errors?.length) {
    return stop("failed", json.errors[0]?.message?.slice(0, 200) ?? "Erreur Goodreads");
  }
  return { data: json.data };
}

/** Interprète la réponse de Goodreads. Ne considère «fait» que si l'étagère renvoyée est bien celle demandée. */
export function verifyShelveResult(status: number, body: string, expectedShelf: string): OpOutcome {
  const { data, outcome } = readResponse<{ shelveBook?: { shelving?: { shelf?: { name?: string } } } }>(status, body);
  if (outcome) return outcome;
  const got = data?.shelveBook?.shelving?.shelf?.name;
  if (got === expectedShelf) return { state: "done" };
  return { state: "failed", error: `Réponse inattendue (étagère «${got ?? "?"}» au lieu de «${expectedShelf}»)` };
}

/** «Fait» seulement si Goodreads renvoie exactement la note demandée (pas une note arrondie). */
export function verifyRateResult(status: number, body: string, expected: number): OpOutcome {
  type Review = { rating?: number | null; preciseRating?: number | null };
  const { data, outcome } = readResponse<{ rateBook?: { review?: Review } }>(status, body);
  if (outcome) return outcome;
  const review = data?.rateBook?.review;
  const got = review?.preciseRating ?? review?.rating;
  if (got === expected) return { state: "done" };
  return { state: "failed", error: `Réponse inattendue (note «${got ?? "?"}» au lieu de «${expected}»)` };
}

const writeAllowed = async (userId: string) => {
  const link = await db.syncLink.findUnique({ where: { userId_provider: { userId, provider: "goodreads" } } });
  return !!link?.tokenHash && link.writeEnabled;
};

/** Le dernier changement l'emporte: une opération en attente ou refusée du même type est remplacée. */
const dropOps = (userId: string, bookId: string, kind: "shelve" | "rate" | "progress" | "review") =>
  db.syncOp.deleteMany({ where: { userId, bookId, kind, status: { in: ["pending", "failed"] } } });

/** Met une nouvelle note en file. Une note effacée ici n'est pas répercutée, mais annule l'envoi en attente. */
export async function enqueueRating(userId: string, bookId: string, rating: number | null): Promise<boolean> {
  await dropOps(userId, bookId, "rate");
  if (!(await writeAllowed(userId))) return false;
  if (rating === null) return false;
  await db.syncOp.create({ data: { userId, bookId, kind: "rate", payload: JSON.stringify({ rating }) } });
  return true;
}

/** Met un changement de statut en file, seulement si l'utilisateur a activé l'écriture vers Goodreads. */
export async function enqueueShelve(userId: string, bookId: string, status: Status | null): Promise<boolean> {
  if (!status) return false; // retirer un livre de toutes les étagères n'est pas répercuté
  await dropOps(userId, bookId, "shelve");
  if (!(await writeAllowed(userId))) return false;
  await db.syncOp.create({
    data: { userId, bookId, kind: "shelve", payload: JSON.stringify({ shelfName: SHELF_NAME[status] }) },
  });
  return true;
}

/** Le texte de l'avis ne s'envoie que par le serveur (session enregistrée); un texte vide n'efface jamais l'avis Goodreads. */
export async function enqueueReview(userId: string, bookId: string, text: string): Promise<boolean> {
  await dropOps(userId, bookId, "review");
  if (!text.trim() || !(await writeAllowed(userId))) return false;
  const link = await db.syncLink.findUnique({ where: { userId_provider: { userId, provider: "goodreads" } } });
  if (!link?.encryptedAuth) return false;
  await db.syncOp.create({ data: { userId, bookId, kind: "review", payload: JSON.stringify({ text }) } });
  return true;
}

/** La progression ne s'envoie que par le serveur (session enregistrée), et seulement en cours de lecture (1 à 99 %). */
export async function enqueueProgress(userId: string, bookId: string, percent: number): Promise<boolean> {
  await dropOps(userId, bookId, "progress");
  if (!(await writeAllowed(userId))) return false;
  const link = await db.syncLink.findUnique({ where: { userId_provider: { userId, provider: "goodreads" } } });
  if (!link?.encryptedAuth) return false;
  if (!(percent >= 1 && percent <= 99)) return false;
  await db.syncOp.create({
    data: { userId, bookId, kind: "progress", payload: JSON.stringify({ percent: Math.round(percent) }) },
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
  // Sans compte confirmé, Goodreads redirige «/review/list» vers l'étagère de l'utilisateur connecté (à confirmer).
  const account = link?.goodreadsUserConfirmed ? link.goodreadsUserId : null;
  const listUrl = `https://www.goodreads.com/review/list${account ? `/${account}` : ""}?shelf=all&per_page=100&sort=date_added&order=d`;
  const empty: PendingWork = { needPages: [], requests: [], jwtPage: null, listUrl };
  // Session confiée au serveur: lui seul envoie, pour ne rien exécuter deux fois.
  if (!link?.writeEnabled || link.encryptedAuth) return empty;

  const ops = await db.syncOp.findMany({
    where: { userId, status: "pending", kind: { in: ["shelve", "rate"] } },
    include: { book: { include: { externalRefs: true } } },
    orderBy: { createdAt: "asc" },
    take: 25,
  });

  const work: PendingWork = { ...empty, needPages: [], requests: [] };
  // Les statuts partent d'abord: noter un livre non classé le range dans «lus» chez Goodreads.
  for (const op of [...ops].sort((a, b) => Number(a.kind === "rate") - Number(b.kind === "rate"))) {
    const gr = op.book.externalRefs.find((r) => r.provider === "goodreads");
    const payload = JSON.parse(op.payload) as { shelfName: string; rating: number };

    if (gr?.apiId) {
      work.requests.push(
        op.kind === "rate"
          ? buildRateRequest(op.id, gr.apiId, payload.rating)
          : buildShelveRequest(op.id, gr.apiId, payload.shelfName),
      );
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
    const { shelfName, rating } = JSON.parse(op.payload) as { shelfName: string; rating: number };
    const rate = op.kind === "rate";
    const outcome = rate ? verifyRateResult(r.status, r.body, rating) : verifyShelveResult(r.status, r.body, shelfName);
    if (outcome.state === "done") {
      const pushed = (Object.keys(SHELF_NAME) as Status[]).find((k) => SHELF_NAME[k] === shelfName);
      // Ensemble: une opération «faite» sans sa référence laisserait une page périmée annuler le changement.
      await db.$transaction(async (tx) => {
        await tx.syncOp.update({ where: { id: op.id }, data: { status: "done", error: null } });
        if (rate) await rememberPushedRating(userId, op.bookId, rating, tx);
        else if (pushed) await rememberPushedStatus(userId, op.bookId, pushed, tx);
      });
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
