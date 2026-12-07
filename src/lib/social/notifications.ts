/** Centre de notifications (lot 7): lecture filtrée selon les droits du moment, jamais de texte d'avis. */
import type { Prisma } from "@prisma/client";
import { db, type DbClient } from "../db";
import { bookHrefSync } from "../library";
import { sendPush } from "../push";
import { friendIdsOf } from "./access";

export const NOTIF_PAGE = 20;
/** Notifications lues supprimées après ce délai (nettoyage opportuniste à la lecture de la liste). */
export const NOTIF_RETENTION_DAYS = 90;
const CHAPTER_KINDS = ["chapter_review", "chapter_comment"];
const DAY = 86_400_000;

export type Cursor = { at: Date; id: string };

/** Curseur `(createdAt, id)` sérialisé: `<ms>.<id>`. */
export const encodeCursor = (c: Cursor) => `${c.at.getTime()}.${c.id}`;
export function decodeCursor(raw: string | null | undefined): Cursor | null {
  const m = raw ? /^(\d{1,15})\.([A-Za-z0-9_-]{1,64})$/.exec(raw) : null;
  return m ? { at: new Date(Number(m[1])), id: m[2] } : null;
}
/** Plus ancien que le curseur, dans l'ordre `createdAt DESC, id DESC`. */
export const olderThan = (c: Cursor | null) =>
  c ? { OR: [{ createdAt: { lt: c.at } }, { createdAt: c.at, id: { lt: c.id } }] } : {};

/** Libellé fixe par type (aucun extrait de texte). Un type inconnu reçoit un libellé générique. */
export function notificationText(kind: string, actor: string, title: string | null, chapter: number | null): string {
  const book = title ? `« ${title} »` : "un livre";
  const ch = chapter ? `le chapitre ${chapter}` : "un chapitre";
  switch (kind) {
    case "chapter_review":
      return `${actor} a publié un avis sur ${ch} de ${book}`;
    case "chapter_comment":
      return `${actor} a répondu dans la discussion sur ${ch} de ${book}`;
    case "review_comment":
      return `${actor} a répondu à un avis sur ${book}`;
    case "review_shared":
      return `${actor} a partagé son avis sur ${book}`;
    default:
      return `${actor} a une nouvelle activité sur ${book}`;
  }
}

/** Lien d'une notification: le chapitre ou la carte d'avis sur la fiche du livre. */
export function notificationHref(kind: string, bookHref: string, chapter: number | null): string {
  if (CHAPTER_KINDS.includes(kind) && chapter) return `${bookHref}#chapitre-${chapter}`;
  if (kind === "review_comment" || kind === "review_shared") return `${bookHref}#avis-amis`;
  return bookHref;
}

/**
 * Filtre de lecture: auteur encore ami (sans blocage), et une notification de chapitre n'apparaît
 * que si le destinataire a lu ce chapitre ou terminé le livre (la pastille ne trahit rien).
 */
export async function visibleWhere(userId: string, client: DbClient = db): Promise<Prisma.NotificationWhereInput> {
  const friends = await friendIdsOf(userId, client);
  const books = await client.notification.findMany({
    where: { userId, kind: { in: CHAPTER_KINDS }, chapter: { not: null } },
    distinct: ["bookId"],
    select: { bookId: true },
    take: 500,
  });
  const bookIds = books.map((b) => b.bookId);
  const [reads, finished, plans] = bookIds.length
    ? await Promise.all([
        client.chapterRead.findMany({ where: { userId, bookId: { in: bookIds } }, select: { bookId: true, chapter: true } }),
        client.shelfItem.findMany({ where: { bookId: { in: bookIds }, shelf: { userId, kind: "read" } }, select: { bookId: true } }),
        client.bookChapters.findMany({ where: { userId, bookId: { in: bookIds } }, select: { bookId: true } }),
      ])
    : [[], [], []];
  const done = new Set(finished.map((f) => f.bookId));
  // Même règle que hasReadChapter (discussions.ts): sans nombre de chapitres, seul le livre terminé compte.
  const planned = new Set(plans.map((p) => p.bookId));
  const byBook = new Map<string, number[]>();
  for (const r of reads) if (!done.has(r.bookId) && planned.has(r.bookId)) byBook.set(r.bookId, [...(byBook.get(r.bookId) ?? []), r.chapter]);
  return {
    userId,
    actorId: { in: friends },
    OR: [
      { kind: { notIn: CHAPTER_KINDS } },
      { chapter: null },
      ...(done.size ? [{ bookId: { in: [...done] } }] : []),
      ...[...byBook].map(([bookId, chapters]) => ({ bookId, chapter: { in: chapters } })),
    ],
  };
}

export type NotificationItem = {
  id: string;
  kind: string;
  text: string;
  href: string;
  read: boolean;
  createdAt: string;
  actor: { id: string; handle: string | null; name: string | null; avatar: { updatedAt: Date } | null };
  book: { title: string; coverUrl: string | null } | null;
};

export async function listNotifications(userId: string, cursorRaw?: string | null, client: DbClient = db) {
  await client.notification.deleteMany({ where: { userId, readAt: { lt: new Date(Date.now() - NOTIF_RETENTION_DAYS * DAY) } } });
  const visible = await visibleWhere(userId, client);
  const rows = await client.notification.findMany({
    where: { AND: [visible, olderThan(decodeCursor(cursorRaw))] },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: NOTIF_PAGE + 1,
    select: {
      id: true, kind: true, bookId: true, chapter: true, createdAt: true, readAt: true,
      actor: { select: { id: true, handle: true, name: true, avatar: { select: { updatedAt: true } } } },
    },
  });
  const page = rows.slice(0, NOTIF_PAGE);
  const books = await client.book.findMany({
    where: { id: { in: [...new Set(page.map((r) => r.bookId))] } },
    include: { externalRefs: { select: { provider: true, externalId: true } } },
  });
  const byId = new Map(books.map((b) => [b.id, b]));
  const items: NotificationItem[] = page.map((r) => {
    const b = byId.get(r.bookId);
    const who = r.actor.name || (r.actor.handle ? `@${r.actor.handle}` : "Un ami");
    return {
      id: r.id,
      kind: r.kind,
      text: notificationText(r.kind, who, b?.title ?? null, r.chapter),
      href: b ? notificationHref(r.kind, bookHrefSync(b), r.chapter) : "/feed/notifications",
      read: r.readAt !== null,
      createdAt: r.createdAt.toISOString(),
      actor: r.actor,
      book: b ? { title: b.title, coverUrl: b.coverUrl } : null,
    };
  });
  const last = page[page.length - 1];
  return { items, nextCursor: rows.length > NOTIF_PAGE && last ? encodeCursor({ at: last.createdAt, id: last.id }) : null };
}

/** Nombre de non lues visibles + date de la plus récente (pour l'ETag du sondage). */
export async function notificationPulse(userId: string, client: DbClient = db) {
  const where = { AND: [await visibleWhere(userId, client), { readAt: null }] };
  const [unread, latest] = await Promise.all([
    client.notification.count({ where }),
    client.notification.findFirst({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { createdAt: true } }),
  ]);
  return { unread, latest: latest?.createdAt.toISOString() ?? null };
}

export const unreadCount = async (userId: string, client: DbClient = db) => (await notificationPulse(userId, client)).unread;

/**
 * Push best-effort pour une notification déjà créée (jamais dans la même transaction, jamais bloquant pour
 * l'appelant: à lancer sans attendre juste après le commit).
 */
export async function pushNotify(recipientIds: string[], kind: string, actorId: string, bookId: string, chapter: number | null) {
  if (!recipientIds.length) return;
  const [actor, book] = await Promise.all([
    db.user.findUnique({ where: { id: actorId }, select: { name: true, handle: true } }),
    db.book.findUnique({ where: { id: bookId }, include: { externalRefs: { select: { provider: true, externalId: true } } } }),
  ]);
  if (!book) return;
  const who = actor?.name || (actor?.handle ? `@${actor.handle}` : "Un ami");
  const body = notificationText(kind, who, book.title, chapter);
  const href = notificationHref(kind, bookHrefSync(book), chapter);
  await Promise.all(recipientIds.map((id) => sendPush(id, { title: "BetterRead", body, url: href }).catch(() => {})));
}

export type MarkTarget = { all: true } | { ids: string[] } | { bookId: string; chapter: number };

/** Marque lu, toujours borné au destinataire. « Tout » ne touche pas les notifications encore masquées. */
export async function markRead(userId: string, target: MarkTarget, client: DbClient = db): Promise<number> {
  const scope: Prisma.NotificationWhereInput =
    "all" in target
      ? await visibleWhere(userId, client)
      : "ids" in target
        ? { id: { in: target.ids.slice(0, 100) } }
        : { bookId: target.bookId, chapter: target.chapter };
  const res = await client.notification.updateMany({
    where: { AND: [{ userId, readAt: null }, scope] },
    data: { readAt: new Date() },
  });
  return res.count;
}
