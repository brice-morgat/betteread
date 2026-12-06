/**
 * Synchro faite par le serveur avec la session de l'utilisateur:
 *  1. lit toute sa bibliothèque et l'importe (fusion à trois voies, les changements en attente sont gardés);
 *  2. envoie les changements en file (seulement si l'écriture est activée);
 *  3. relit la bibliothèque: un statut ou une note n'est «fait» que si Goodreads l'affiche.
 */
import { db } from "./db";
import { GOODREADS, GoodreadsClient, GoodreadsError, type Cookies } from "./goodreadsClient";
import { parseShelfPage } from "./goodreadsParsers";
import type { GoodreadsRow } from "./goodreadsCsv";
import { mergeDuplicates } from "./duplicateBooks";
import { applyRemovals } from "./goodreadsRemovals";
import { pullReviews, pushReview, REVIEW_AUTO, REVIEW_MANUAL } from "./goodreadsReviews";
import { expireSession, encryptSession, loadSession, renewSession } from "./goodreadsSession";
import { forgetPushMemory, rememberPushedRating, rememberPushedStatus } from "./goodreadsSnapshot";
import { ingestShelfPage } from "./ingestGoodreads";
import type { Status } from "./library";
import { SHELF_NAME } from "./syncOps";

const PER_PAGE = 100;
const MAX_PAGES = 50;
const MAX_OPS = 25;

export interface Deps {
  fetch?: typeof fetch;
  /** Pause entre deux requêtes, pour ne pas solliciter Goodreads en rafale. */
  pause?: () => Promise<unknown>;
  /** Lecture lancée à l'ouverture de l'application, pas par un clic: moins d'avis relus. */
  auto?: boolean;
}

const defaultPause = () => new Promise((r) => setTimeout(r, 700));
const where = (userId: string) => ({ userId_provider: { userId, provider: "goodreads" } });
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

export class SessionRejected extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Vérifie auprès de Goodreads la session envoyée par l'extension, puis l'enregistre chiffrée. */
export async function saveSession(userId: string, cookies: Cookies, deps: Deps = {}) {
  const client = new GoodreadsClient(cookies, deps.fetch);
  const account = await client.accountId();
  const link = await db.syncLink.findUnique({ where: where(userId) });
  if (!link?.tokenHash) throw new SessionRejected(401, "Jeton invalide ou révoqué.");
  if (link.goodreadsUserConfirmed && link.goodreadsUserId !== account) {
    throw new SessionRejected(
      409,
      "Ce navigateur est connecté à un autre compte Goodreads que celui confirmé dans les Réglages.",
    );
  }
  // Première session: le serveur peut désormais écrire seul, l'utilisateur doit le réautoriser en connaissance de cause.
  const first = !link.encryptedAuth && link.status !== "session-expired";
  await db.syncLink.update({
    where: where(userId),
    data: {
      encryptedAuth: encryptSession(userId, { cookies: client.cookies(), savedAt: new Date().toISOString() }),
      status: "connected",
      ...(first ? { writeEnabled: false } : {}),
      ...(link.goodreadsUserConfirmed ? {} : { goodreadsUserId: account }),
    },
  });
  return { account, confirmed: link.goodreadsUserConfirmed };
}

const shelfPath = (account: string, page: number) =>
  `/review/list/${account}?shelf=all&per_page=${PER_PAGE}&sort=date_added&order=d&page=${page}`;

/** Parcourt toutes les pages de la bibliothèque. `complete`: autant de livres lus que Goodreads en annonce. */
async function readLibrary(
  client: GoodreadsClient,
  account: string,
  pause: () => Promise<unknown>,
  onPage?: (html: string, url: string) => Promise<void>,
): Promise<{ rows: Map<string, GoodreadsRow>; complete: boolean }> {
  const rows = new Map<string, GoodreadsRow>();
  let total: number | undefined;
  for (let page = 1; page <= MAX_PAGES; page++) {
    if (page > 1) await pause();
    const res = await client.get(shelfPath(account, page));
    if (res.status !== 200 || !res.url.pathname.startsWith(`/review/list/${account}`)) {
      throw new GoodreadsError("unavailable", `Bibliothèque illisible (code ${res.status}).`);
    }
    const parsed = parseShelfPage(res.html);
    total = parsed.totalBooks ?? total;
    const fresh = parsed.rows.filter((r) => !rows.has(r.goodreadsId));
    if (!fresh.length) break;
    for (const row of fresh) rows.set(row.goodreadsId, row);
    await onPage?.(res.html, `${GOODREADS}${shelfPath(account, page)}`);
    if (total !== undefined && rows.size >= total) break;
  }
  return { rows, complete: total !== undefined && rows.size >= total };
}

interface Payload {
  shelfName?: string;
  rating?: number;
  percent?: number;
  text?: string;
}

/** Identifiant Goodreads du livre; à défaut, retrouvé par l'ISBN. */
async function goodreadsBookId(client: GoodreadsClient, bookId: string): Promise<string | null> {
  const book = await db.book.findUnique({ where: { id: bookId }, include: { externalRefs: true } });
  const known = book?.externalRefs.find((r) => r.provider === "goodreads")?.externalId;
  if (known) return known;
  if (!book?.isbn13) return null;
  const id = await client.bookIdForIsbn(book.isbn13);
  if (!id) return null;
  await db.externalRef.upsert({
    where: { provider_externalId: { provider: "goodreads", externalId: id } },
    create: { bookId, provider: "goodreads", externalId: id },
    update: {},
  });
  return id;
}

function send(client: GoodreadsClient, kind: string, grId: string, payload: Payload) {
  if (kind === "shelve") {
    return client.post("/shelf/add_to_shelf", { book_id: grId, name: payload.shelfName!, a: "" });
  }
  if (kind === "rate") {
    const query = `no_lightbox=true&queue=false&stars_click=true&rating=${payload.rating}&ref=undefined`;
    return client.post(`/review/rate/${grId}?${query}`, {}, `/review/edit/${grId}`);
  }
  return client.post("/user_status.json", {
    "user_status[book_id]": grId,
    "user_status[percent]": String(payload.percent),
    "user_status[body]": "",
  });
}

const isJson = (body: string) => {
  try {
    JSON.parse(body);
    return true;
  } catch {
    return false;
  }
};

/** `updateMany`: l'opération a pu être remplacée par un changement plus récent pendant l'envoi. */
const mark = (id: string, status: "pending" | "done" | "failed", error: string | null) =>
  db.syncOp.updateMany({ where: { id, status: "pending" }, data: { status, error } });

const ORDER: Record<string, number> = { shelve: 0, rate: 1, progress: 2, review: 3 };

async function pushPending(
  userId: string,
  client: GoodreadsClient,
  account: string,
  pause: () => Promise<unknown>,
): Promise<{ done: number; failed: number }> {
  const ops = await db.syncOp.findMany({
    where: { userId, status: "pending", kind: { in: Object.keys(ORDER) } },
    orderBy: { createdAt: "asc" },
    take: MAX_OPS,
  });
  const summary = { done: 0, failed: 0 };
  const fail = async (id: string, error: string) => {
    await mark(id, "failed", error);
    summary.failed++;
  };
  const shelved = new Set<string>(); // livres dont le statut vient d'être envoyé dans ce lot
  const toVerify: { id: string; bookId: string; kind: string; grId: string; payload: Payload }[] = [];

  // Les statuts partent d'abord: noter un livre non classé le range dans «lus» chez Goodreads.
  for (const op of [...ops].sort((a, b) => ORDER[a.kind] - ORDER[b.kind])) {
    const payload = JSON.parse(op.payload) as Payload;
    // L'utilisateur a pu couper l'écriture ou annuler depuis la lecture de la file.
    const link = await db.syncLink.findUnique({ where: where(userId) });
    if (!link?.writeEnabled) break;
    if (!(await db.syncOp.count({ where: { id: op.id, status: "pending" } }))) continue;

    await pause();
    const grId = await goodreadsBookId(client, op.bookId);
    if (!grId) {
      await fail(op.id, "Livre introuvable sur Goodreads (ni identifiant ni ISBN)");
      continue;
    }
    if (op.kind === "review") {
      try {
        const known = (await db.goodreadsSnapshot.findUnique({ where: { userId_bookId: { userId, bookId: op.bookId } } }))?.data;
        const onShelf = shelved.has(op.bookId) || !!(known && JSON.parse(known).status);
        const out = await pushReview(userId, op.bookId, client, grId, payload.text ?? "", onShelf, pause);
        if (out.state === "done") {
          await mark(op.id, "done", null);
          summary.done++;
        } else await fail(op.id, out.error);
      } catch (e) {
        if (!(e instanceof GoodreadsError) || e.kind === "expired") throw e;
        // Bloqué ou indisponible: l'avis reste en attente, et on n'insiste pas.
        await mark(op.id, "pending", e.message);
        break;
      }
      continue;
    }
    if (op.kind === "shelve") shelved.add(op.bookId);
    const res = await send(client, op.kind, grId, payload);
    if (res.status === 429 || res.status >= 500) {
      await mark(op.id, "pending", `Goodreads indisponible (code ${res.status})`);
    } else if (res.status < 200 || res.status >= 400) {
      await fail(op.id, `Refusé par Goodreads (code ${res.status})`);
    } else if (op.kind === "progress") {
      // La progression n'apparaît pas dans l'étagère: seule la réponse JSON permet de la confirmer.
      if (res.status < 300 && isJson(res.body)) {
        await mark(op.id, "done", null);
        summary.done++;
      } else await fail(op.id, "Réponse inattendue de Goodreads");
    } else {
      toVerify.push({ id: op.id, bookId: op.bookId, kind: op.kind, grId, payload });
    }
  }

  if (!toVerify.length) return summary;
  await pause();
  const { rows } = await readLibrary(client, account, pause);
  for (const op of toVerify) {
    const row = rows.get(op.grId);
    const status = (Object.keys(SHELF_NAME) as Status[]).find((k) => SHELF_NAME[k] === op.payload.shelfName);
    const rate = op.kind === "rate";
    const confirmed = rate ? row?.rating === op.payload.rating : !!status && row?.status === status;
    if (!confirmed) {
      await fail(op.id, `Envoyé, mais Goodreads n'affiche pas ${rate ? "cette note" : "ce statut"}`);
      continue;
    }
    await db.$transaction(async (tx) => {
      await tx.syncOp.updateMany({ where: { id: op.id, status: "pending" }, data: { status: "done", error: null } });
      if (rate) await rememberPushedRating(userId, op.bookId, op.payload.rating!, tx);
      else await rememberPushedStatus(userId, op.bookId, status!, tx);
    });
    summary.done++;
  }
  return summary;
}

export interface SyncResult {
  ok: boolean;
  message: string;
  /** Quelque chose a changé ici ou sur Goodreads: l'écran peut se rafraîchir. */
  changed?: boolean;
}

async function run(userId: string, mode: "full" | "push", deps: Deps): Promise<SyncResult> {
  const pause = deps.pause ?? defaultPause;
  const session = await loadSession(userId);
  if (!session) return { ok: false, message: "Aucune session Goodreads enregistrée: envoyez-la avec l'extension." };
  const link = await db.syncLink.findUnique({ where: where(userId) });
  if (!link?.goodreadsUserConfirmed || !link.goodreadsUserId) {
    return { ok: false, message: "Confirmez d'abord votre compte Goodreads dans les Réglages." };
  }
  const account = link.goodreadsUserId;
  const client = new GoodreadsClient(session.cookies, deps.fetch);
  let rejected = false;

  try {
    if ((await client.accountId()) !== account) {
      return { ok: false, message: "La session enregistrée n'est pas celle du compte confirmé." };
    }
    const parts: string[] = [];
    let applied = 0;
    if (mode === "full") {
      await forgetPushMemory(userId);
      let created = 0;
      let changed = 0;
      let details = 0;
      const { rows, complete } = await readLibrary(client, account, pause, async (html, url) => {
        const { stats } = await ingestShelfPage(userId, html, url);
        created += stats.created;
        changed += stats.statusSet + stats.statusUpdated;
        details += stats.detailsUpdated + stats.listsRemoved;
      });
      parts.push(plural(rows.size, "livre lu sur Goodreads", "livres lus sur Goodreads"));
      if (created) parts.push(plural(created, "ajouté", "ajoutés"));
      if (changed) parts.push(plural(changed, "statut mis à jour", "statuts mis à jour"));
      if (details) parts.push(plural(details, "note, date ou liste mise à jour", "notes, dates ou listes mises à jour"));
      // Quelques avis par synchro: chacun est une page de plus à demander.
      const reviews = await pullReviews(userId, client, new Set(rows.keys()), pause, deps.auto ? REVIEW_AUTO : REVIEW_MANUAL);
      if (reviews.applied) parts.push(plural(reviews.applied, "avis repris de Goodreads", "avis repris de Goodreads"));
      if (reviews.conflicts) parts.push(plural(reviews.conflicts, "avis différent (voir Réglages)", "avis différents (voir Réglages)"));
      const duplicates = await mergeDuplicates(userId);
      if (duplicates) parts.push(plural(duplicates, "doublon fusionné", "doublons fusionnés"));
      const gone = complete ? await applyRemovals(userId, new Set(rows.keys())) : { removed: 0, conflicts: 0, held: 0 };
      if (gone.removed) parts.push(plural(gone.removed, "livre retiré (comme sur Goodreads)", "livres retirés (comme sur Goodreads)"));
      if (gone.conflicts) parts.push(plural(gone.conflicts, "retrait à vérifier (voir Réglages)", "retraits à vérifier (voir Réglages)"));
      if (gone.held) parts.push(`${gone.held} livres absents de Goodreads: rien retiré, c'est trop pour être sûr`);
      applied = created + changed + details + duplicates + gone.removed + gone.conflicts + reviews.applied + reviews.conflicts;
    }
    const pushed = await pushPending(userId, client, account, pause);
    if (pushed.done) parts.push(plural(pushed.done, "changement envoyé", "changements envoyés"));
    if (pushed.failed) parts.push(`${plural(pushed.failed, "échec", "échecs")} (voir Réglages)`);
    // «Dernière synchro» désigne la dernière lecture de la bibliothèque, pas un simple envoi.
    await db.syncLink.update({
      where: where(userId),
      data: { status: "connected", ...(mode === "full" ? { lastSyncAt: new Date() } : {}) },
    });
    return {
      ok: !pushed.failed,
      message: parts.join(" · ") || "Rien à envoyer.",
      changed: applied + pushed.done + pushed.failed > 0,
    };
  } catch (e) {
    if (e instanceof GoodreadsError) {
      if (e.kind === "expired") {
        rejected = true;
        await expireSession(userId, session.sealed);
      }
      // Gardé sur ce qui attend, pour que les Réglages disent pourquoi (envois faits après la réponse compris).
      await db.syncOp.updateMany({ where: { userId, status: "pending" }, data: { error: e.message } });
      console.warn("[goodreads] synchro serveur:", e.message);
      return { ok: false, message: e.message };
    }
    console.error("[goodreads] synchro serveur:", e instanceof Error ? e.message : "erreur inconnue");
    return { ok: false, message: "La synchro a échoué (page Goodreads non reconnue ?)." };
  } finally {
    if (client.changed && !rejected) {
      await renewSession(userId, session.sealed, { cookies: client.cookies(), savedAt: session.savedAt });
    }
  }
}

const queues = new Map<string, Promise<unknown>>();

/** Une seule synchro à la fois par utilisateur (un seul processus serveur): les suivantes attendent leur tour. */
export function serverSync(userId: string, mode: "full" | "push" = "full", deps: Deps = {}): Promise<SyncResult> {
  const next = (queues.get(userId) ?? Promise.resolve()).then(() => run(userId, mode, deps));
  const tail = next.catch(() => {});
  queues.set(userId, tail);
  void tail.then(() => queues.get(userId) === tail && queues.delete(userId));
  return next;
}

/** Lecture automatique: au plus une toutes les deux minutes, et une demi-heure de répit après un échec. */
export const AUTO_EVERY_MS = 2 * 60_000;
export const AUTO_BACKOFF_MS = 30 * 60_000;
const autoNext = new Map<string, number>();

export async function autoSync(userId: string, deps: Deps = {}, now = Date.now()): Promise<SyncResult> {
  if (now < (autoNext.get(userId) ?? 0)) return { ok: true, message: "", changed: false };
  autoNext.set(userId, now + AUTO_EVERY_MS); // réservé avant l'attente: deux onglets ne lancent qu'une lecture
  const result = await serverSync(userId, "full", { ...deps, auto: true });
  // Ne pas insister, surtout face au contrôle anti-robot.
  if (!result.ok) autoNext.set(userId, now + AUTO_BACKOFF_MS);
  return result;
}
