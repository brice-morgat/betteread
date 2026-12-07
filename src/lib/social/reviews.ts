import { condenseInputFrom, hasCondenseMaterial } from "../condense";
import { db, type DbClient } from "../db";
import { areFriends, friendIdsOf } from "./access";
import { limit, missing, SocialError } from "./http";
import { pushNotify } from "./notifications";

/** Avis final partagé et réponses (docs/specs/social.md, lot 2). Le partage est un état LOCAL: rien ne part vers Goodreads. */
export const REVIEWS_PAGE = 20;
export const COMMENTS_PAGE = 20;
export const COMMENT_MAX = 2000;
export const LATEST_COMMENTS = 3;

export type Visibility = "private" | "friends";
/** Fail-closed: toute valeur inconnue vaut « private ». */
export const asVisibility = (v: string | null | undefined): Visibility => (v === "friends" ? "friends" : "private");

/** Règle 1.1: l'auteur voit toujours son avis; un ami seulement si l'avis est partagé. */
export function canSeeReviewRule(o: { viewerId: string; authorId: string; visibility: string; friends: boolean }): boolean {
  return o.viewerId === o.authorId || (asVisibility(o.visibility) === "friends" && o.friends);
}

/** Règle 1.2: texte envoyé si livre terminé, ou si révélé à la demande et pas « tout l'avis est un spoiler ». */
export function textAllowed(o: { finished: boolean; reveal: boolean; spoilerAll: boolean }): boolean {
  return o.finished || (o.reveal && !o.spoilerAll);
}

type Reader = DbClient;
const authorFields = { id: true, handle: true, name: true, avatar: { select: { updatedAt: true } } } as const;
type AuthorRow = { id: string; handle: string | null; name: string | null; avatar: { updatedAt: Date } | null };
export type AuthorDTO = { id: string; handle: string | null; name: string | null; bio: null; avatar: { updatedAt: string } | null };
const toAuthor = (u: AuthorRow): AuthorDTO => ({
  id: u.id,
  handle: u.handle,
  name: u.name,
  bio: null,
  avatar: u.avatar ? { updatedAt: u.avatar.updatedAt.toISOString() } : null,
});

/** Statut « lu » sur ce livre. */
export async function hasFinished(userId: string, bookId: string, client: Reader = db): Promise<boolean> {
  const row = await client.shelfItem.findFirst({ where: { bookId, shelf: { userId, kind: "read" } }, select: { id: true } });
  return row !== null;
}

/** Clé de l'événement « avis partagé » (une par livre et par auteur): marque aussi la première publication. */
export const sharedKey = (userId: string, bookId: string) => `review:${userId}:${bookId}`;

export type ShareState = { visibility: Visibility; spoilerAll: boolean; hasReview: boolean; hasHandle: boolean; friendCount: number };

export async function getShareState(userId: string, bookId: string, client: Reader = db): Promise<ShareState> {
  const [review, user, friends] = await Promise.all([
    client.review.findUnique({ where: { userId_bookId: { userId, bookId } }, select: { visibility: true, spoilerAll: true, content: true, rating: true } }),
    client.user.findUnique({ where: { id: userId }, select: { handle: true } }),
    friendIdsOf(userId, client),
  ]);
  return {
    visibility: asVisibility(review?.visibility),
    spoilerAll: review?.spoilerAll ?? false,
    hasReview: !!review && (review.content.trim() !== "" || review.rating !== null),
    hasHandle: !!user?.handle,
    friendCount: friends.length,
  };
}

/**
 * Partage / retrait. N'écrit que `visibility` et `spoilerAll` (aucune file Goodreads).
 * Première publication: événement `review_shared` et une notification par ami, une seule fois.
 */
export async function setReviewSharing(
  userId: string,
  bookId: string,
  input: { visibility: Visibility; spoilerAll?: boolean },
  client: DbClient = db,
): Promise<ShareState> {
  const review = await client.review.findUnique({ where: { userId_bookId: { userId, bookId } } });
  if (!review) throw missing();
  if (input.visibility === "friends") {
    if (!review.content.trim() && review.rating === null) throw new SocialError("Enregistrez d’abord votre avis.", 409);
    const user = await client.user.findUnique({ where: { id: userId }, select: { handle: true } });
    if (!user?.handle) throw new SocialError("Choisissez d’abord votre pseudo.", 400);
  }
  await client.review.update({
    where: { id: review.id },
    data: { visibility: input.visibility, ...(input.spoilerAll === undefined ? {} : { spoilerAll: input.spoilerAll }) },
  });
  if (input.visibility === "friends") {
    const key = sharedKey(userId, bookId);
    const first = !(await client.activity.findUnique({ where: { dedupeKey: key }, select: { id: true } }));
    if (first) {
      await client.activity.create({ data: { userId, kind: "review_shared", bookId, dedupeKey: key } });
      const friends = await friendIdsOf(userId, client);
      if (friends.length) {
        await client.notification.createMany({
          data: friends.map((to) => ({ userId: to, actorId: userId, kind: "review_shared", bookId, reviewId: review.id })),
        });
        void pushNotify(friends, "review_shared", userId, bookId, null);
      }
    }
  }
  return getShareState(userId, bookId, client);
}

export type FriendReviewDTO = {
  id: string;
  author: AuthorDTO;
  rating: number | null;
  content: string | null;
  locked: boolean;
  spoilerAll: boolean;
  updatedAt: string;
  edited: boolean;
  commentCount: number;
};

/** Avis partagés des amis sur ce livre (20 par page, plus récents d'abord). Texte selon la règle 1.2. */
export async function listFriendReviews(
  viewerId: string,
  bookId: string,
  opts: { cursor?: string | null; reveal?: boolean; id?: string | null } = {},
  client: Reader = db,
): Promise<{ items: FriendReviewDTO[]; nextCursor: string | null; finished: boolean }> {
  const [friends, finished] = await Promise.all([friendIdsOf(viewerId, client), hasFinished(viewerId, bookId, client)]);
  if (!friends.length) return { items: [], nextCursor: null, finished };
  const rows = await client.review.findMany({
    where: { bookId, visibility: "friends", userId: { in: friends }, ...(opts.id ? { id: opts.id } : {}) },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
    take: REVIEWS_PAGE + 1,
    include: { user: { select: authorFields } },
  });
  const page = rows.slice(0, REVIEWS_PAGE);
  const ids = page.map((r) => r.id);
  const allowed = [viewerId, ...friends];
  const [counts, shares] = await Promise.all([
    ids.length
      ? client.comment.groupBy({ by: ["reviewId"], where: { reviewId: { in: ids }, authorId: { in: allowed }, hiddenAt: null }, _count: { _all: true } })
      : [],
    client.activity.findMany({ where: { dedupeKey: { in: page.map((r) => sharedKey(r.userId, bookId)) } }, select: { dedupeKey: true, createdAt: true } }),
  ]);
  const count = new Map(counts.map((c) => [c.reviewId, c._count._all]));
  const sharedAt = new Map(shares.map((s) => [s.dedupeKey, s.createdAt]));
  const items = page.map((r): FriendReviewDTO => {
    const open = textAllowed({ finished, reveal: !!opts.reveal, spoilerAll: r.spoilerAll });
    const at = sharedAt.get(sharedKey(r.userId, bookId));
    return {
      id: r.id,
      author: toAuthor(r.user),
      rating: r.rating,
      content: open ? r.content : null,
      locked: !open,
      spoilerAll: r.spoilerAll,
      updatedAt: r.updatedAt.toISOString(),
      edited: !!at && r.updatedAt.getTime() - at.getTime() > 60_000,
      commentCount: count.get(r.id) ?? 0,
    };
  });
  return { items, nextCursor: rows.length > REVIEWS_PAGE ? page[page.length - 1].id : null, finished };
}

/** Avis visible par ce lecteur, sinon 404 (jamais 403: ne rien révéler). */
async function visibleReview(viewerId: string, reviewId: string, client: Reader) {
  const review = await client.review.findUnique({ where: { id: reviewId }, select: { id: true, userId: true, bookId: true, visibility: true } });
  if (!review) throw missing();
  const friends = review.userId !== viewerId && (await areFriends(viewerId, review.userId, client));
  if (!canSeeReviewRule({ viewerId, authorId: review.userId, visibility: review.visibility, friends })) throw missing();
  return review;
}

export type CommentDTO = {
  id: string;
  author: AuthorDTO;
  parentId: string | null;
  replyTo: string | null;
  content: string | null;
  locked: boolean;
  deleted: boolean;
  spoilerAll: boolean;
  createdAt: string;
  edited: boolean;
  mine: boolean;
};

/** Réponses visibles d'un avis: les siennes et celles de ses amis (pas celles d'inconnus), plus récentes d'abord. */
export async function listReviewComments(
  viewerId: string,
  reviewId: string,
  opts: { cursor?: string | null; reveal?: boolean; take?: number } = {},
  client: Reader = db,
): Promise<{ items: CommentDTO[]; nextCursor: string | null; total: number }> {
  const review = await visibleReview(viewerId, reviewId, client);
  const friends = await friendIdsOf(viewerId, client);
  const finished = review.userId === viewerId || (await hasFinished(viewerId, review.bookId, client));
  const where = { reviewId, authorId: { in: [viewerId, ...friends] }, hiddenAt: null };
  const take = Math.min(opts.take ?? COMMENTS_PAGE, COMMENTS_PAGE);
  const [rows, total] = await Promise.all([
    client.comment.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
      take: take + 1,
      include: { author: { select: authorFields }, parent: { select: { author: { select: { handle: true } } } } },
    }),
    client.comment.count({ where }),
  ]);
  const page = rows.slice(0, take);
  const items = page.map((c): CommentDTO => {
    const mine = c.authorId === viewerId;
    const open = !c.deletedAt && (mine || textAllowed({ finished, reveal: !!opts.reveal, spoilerAll: c.spoilerAll }));
    return {
      id: c.id,
      author: toAuthor(c.author),
      parentId: c.parentId,
      replyTo: c.parent?.author.handle ?? null,
      content: open ? c.content : null,
      locked: !c.deletedAt && !open,
      deleted: !!c.deletedAt,
      spoilerAll: c.spoilerAll,
      createdAt: c.createdAt.toISOString(),
      edited: c.updatedAt.getTime() - c.createdAt.getTime() > 60_000 && !c.deletedAt,
      mine,
    };
  });
  return { items, nextCursor: rows.length > take ? page[page.length - 1].id : null, total };
}

const cleanContent = (s: string) => {
  const text = s.trim();
  if (!text) throw new SocialError("Écrivez votre réponse.", 400);
  if (text.length > COMMENT_MAX) throw new SocialError(`${COMMENT_MAX} caractères au plus.`, 400);
  return text;
};

/**
 * Répondre à un avis partagé. Il faut voir l'avis (ami, partagé, sans blocage); finir le livre n'est pas exigé.
 * Notifications `review_comment`: auteur de l'avis, auteur du parent, autres participants, dédoublonnés,
 * jamais l'auteur de la réponse et seulement des personnes qui voient l'avis et connaissent l'auteur de la réponse.
 */
export async function addReviewComment(
  userId: string,
  reviewId: string,
  input: { content: string; parentId?: string | null; spoilerAll?: boolean },
  client: DbClient = db,
) {
  const content = cleanContent(input.content);
  const review = await visibleReview(userId, reviewId, client);
  if (asVisibility(review.visibility) !== "friends") throw missing();
  let parentAuthor: string | null = null;
  if (input.parentId) {
    const parent = await client.comment.findUnique({ where: { id: input.parentId }, select: { reviewId: true, authorId: true, hiddenAt: true } });
    if (!parent || parent.reviewId !== reviewId || parent.hiddenAt) throw missing();
    if (parent.authorId !== userId && !(await areFriends(userId, parent.authorId, client))) throw missing();
    parentAuthor = parent.authorId;
  }
  limit(`review-comment:${userId}`, 60);
  limit(`review-comment:${userId}`, 300, true);
  const comment = await client.comment.create({
    data: { authorId: userId, reviewId, parentId: input.parentId ?? null, content, spoilerAll: !!input.spoilerAll },
  });
  const participants = await client.comment.findMany({
    where: { reviewId, deletedAt: null },
    distinct: ["authorId"],
    select: { authorId: true },
    take: 200,
  });
  const [mine, theirs] = await Promise.all([friendIdsOf(userId, client), friendIdsOf(review.userId, client)]);
  const knowsMe = new Set(mine);
  const seesReview = new Set([review.userId, ...theirs]);
  const recipients = [...new Set([review.userId, parentAuthor, ...participants.map((p) => p.authorId)])].filter(
    (to): to is string => !!to && to !== userId && knowsMe.has(to) && seesReview.has(to),
  );
  if (recipients.length) {
    await client.notification.createMany({
      data: recipients.map((to) => ({ userId: to, actorId: userId, kind: "review_comment", bookId: review.bookId, reviewId, commentId: comment.id })),
    });
    void pushNotify(recipients, "review_comment", userId, review.bookId, null);
  }
  return { id: comment.id };
}

/** Modifier sa propre réponse (avis final ou chapitre: seul l'auteur peut). */
export async function editComment(userId: string, id: string, input: { content: string; spoilerAll?: boolean }, client: DbClient = db) {
  const content = cleanContent(input.content);
  const comment = await client.comment.findUnique({ where: { id }, select: { authorId: true, deletedAt: true } });
  if (!comment || comment.authorId !== userId || comment.deletedAt) throw missing();
  await client.comment.update({ where: { id }, data: { content, ...(input.spoilerAll === undefined ? {} : { spoilerAll: input.spoilerAll }) } });
  return { ok: true };
}

/** Supprimer sa réponse: conservée vide (« Message supprimé ») si d'autres y répondent, sinon supprimée. */
export async function deleteComment(userId: string, id: string, client: DbClient = db) {
  const comment = await client.comment.findUnique({ where: { id }, select: { authorId: true, _count: { select: { replies: true } } } });
  if (!comment || comment.authorId !== userId) throw missing();
  if (comment._count.replies > 0) {
    await client.comment.update({ where: { id }, data: { content: "", deletedAt: new Date() } });
    return { deleted: "soft" as const };
  }
  await client.notification.deleteMany({ where: { commentId: id } });
  await client.comment.delete({ where: { id } });
  return { deleted: "hard" as const };
}

/** Mon avis (identifiant et nombre de réponses visibles), pour afficher les réponses reçues sous « Mon avis ». */
export async function myReviewThread(userId: string, bookId: string, client: Reader = db) {
  const review = await client.review.findUnique({ where: { userId_bookId: { userId, bookId } }, select: { id: true } });
  if (!review) return null;
  const friends = await friendIdsOf(userId, client);
  const commentCount = await client.comment.count({ where: { reviewId: review.id, authorId: { in: [userId, ...friends] }, hiddenAt: null } });
  return { id: review.id, commentCount };
}

/** Données de la fiche pour « Mon avis » et « Avis de mes amis » (une seule fonction appelée par la page). */
export async function reviewSectionData(
  userId: string,
  bookId: string,
  finished: boolean,
  notes: { content: string; page: number | null; isQuote: boolean; chapter: number | null; createdAt: string }[],
  titles: readonly string[],
) {
  const [share, friends, mine, chapterReviews] = await Promise.all([
    getShareState(userId, bookId),
    listFriendReviews(userId, bookId),
    myReviewThread(userId, bookId),
    finished ? myChapterReviews(userId, bookId) : Promise.resolve([]),
  ]);
  const input = finished ? condenseInputFrom(notes, chapterReviews, titles) : null;
  return { share, friends, mine, condense: input && hasCondenseMaterial(input) ? input : null };
}

/** Mes avis de chapitre (pour le condensé de fin de livre): note et texte, jamais ceux des autres. */
export async function myChapterReviews(userId: string, bookId: string, client: Reader = db) {
  return client.chapterReview.findMany({
    where: { userId, bookId },
    select: { chapter: true, rating: true, content: true },
    orderBy: { chapter: "asc" },
    take: 200,
  });
}
