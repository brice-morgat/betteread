/**
 * Discussions par chapitre (docs/specs/social.md, lot 3): avis de chapitre (note + texte), réponses, notifications.
 * Règle anti-spoil appliquée ICI (serveur): un lecteur ne reçoit rien d'un chapitre qu'il n'a pas lu (ni contenu ni
 * décompte), sauf s'il a terminé le livre. Les droits sont recalculés à chaque lecture (amitié, blocage, lecture).
 */
import { db } from "../db";
import { RateLimiter } from "../rateLimit";
import { friendIdsOf, MAX_FRIENDS } from "./access";
import { pushNotify } from "./notifications";

export const MAX_CHAPTER_REVIEW = 5000;
export const MAX_COMMENT = 2000;
/** Réponses chargées par avis (les plus récentes). */
export const COMMENTS_PER_REVIEW = 100;
export const CHAPTER_KINDS = ["chapter_review", "chapter_comment"] as const;

export class DiscussionError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}
const missing = () => new DiscussionError("Introuvable", 404);

/* ---------- Débit: 30 publications par minute, 300 par jour (avis publiés et réponses confondus) ---------- */
const perMinute = new RateLimiter(60_000);
const perDay = new RateLimiter(86_400_000);
export function limitPublish(userId: string, now = Date.now()) {
  if (perMinute.isBlocked(userId, 30, now) || perDay.isBlocked(userId, 300, now))
    throw new DiscussionError("Trop de publications. Réessayez dans un instant.", 429);
  perMinute.add(userId, now);
  perDay.add(userId, now);
}
/** Pour les tests. */
export function resetPublishLimits() {
  perMinute.clear();
  perDay.clear();
}

/* ---------- Règles pures ---------- */

export type ViewerAccess = { readChapters: ReadonlySet<number>; finished: boolean; total: number | null };

/** Le lecteur a-t-il lu ce chapitre (ou terminé le livre)? Sans total de chapitres, seul le livre terminé compte. */
export const hasReadChapter = (a: ViewerAccess, chapter: number): boolean =>
  a.finished || (a.total !== null && a.readChapters.has(chapter));

/** Règle 1.2: ami, sans blocage, et chapitre lu (le simple déverrouillage ne suffit pas). */
export function canSeeChapterThread(input: {
  friends: boolean;
  blocked: boolean;
  viewerReadChapters: number[];
  viewerFinished: boolean;
  viewerTotal: number | null;
  chapter: number;
}): boolean {
  if (!input.friends || input.blocked) return false;
  return hasReadChapter(
    { readChapters: new Set(input.viewerReadChapters), finished: input.viewerFinished, total: input.viewerTotal },
    input.chapter,
  );
}

const quarter = (n: number) => Math.abs(n * 4 - Math.round(n * 4)) < 1e-9;
export function validateReview(input: { rating: number | null; content: string }) {
  const content = input.content.trim();
  if (input.rating !== null && (input.rating < 0.25 || input.rating > 5 || !quarter(input.rating)))
    throw new DiscussionError("La note va de 0,25 à 5 par pas de 0,25.", 400);
  if (content.length > MAX_CHAPTER_REVIEW)
    throw new DiscussionError(`Un avis de chapitre fait au plus ${MAX_CHAPTER_REVIEW} caractères.`, 400);
  if (input.rating === null && !content) throw new DiscussionError("Donnez une note ou écrivez quelques mots.", 400);
  return { rating: input.rating, content };
}
function validateComment(content: string) {
  const text = content.trim();
  if (!text) throw new DiscussionError("La réponse est vide.", 400);
  if (text.length > MAX_COMMENT) throw new DiscussionError(`Une réponse fait au plus ${MAX_COMMENT} caractères.`, 400);
  return text;
}

/* ---------- Lecture des droits ---------- */

export async function viewerAccess(userId: string, bookId: string): Promise<ViewerAccess> {
  const [reads, plan, finished] = await Promise.all([
    db.chapterRead.findMany({ where: { userId, bookId }, select: { chapter: true } }),
    db.bookChapters.findUnique({ where: { userId_bookId: { userId, bookId } }, select: { total: true } }),
    db.shelfItem.findFirst({ where: { bookId, shelf: { userId, kind: "read" } }, select: { id: true } }),
  ]);
  return { readChapters: new Set(reads.map((r) => r.chapter)), finished: finished !== null, total: plan?.total ?? null };
}

/* ---------- DTO ---------- */

export type DiscussionAuthor = { id: string; name: string; handle: string | null; avatar: { updatedAt: string } | null };
export type DiscussionComment = {
  id: string;
  author: DiscussionAuthor;
  /** Pseudo du destinataire quand c'est une réponse à une réponse. */
  replyTo: string | null;
  content: string;
  spoilerAll: boolean;
  deleted: boolean;
  mine: boolean;
  createdAt: string;
  edited: boolean;
};
export type DiscussionReview = {
  id: string;
  author: DiscussionAuthor;
  rating: number | null;
  content: string;
  spoilerAll: boolean;
  createdAt: string;
  updatedAt: string;
  edited: boolean;
  /** Nombre de chapitres de l'exemplaire de l'auteur (la numérotation peut différer). */
  authorTotal: number | null;
  comments: DiscussionComment[];
  moreComments: boolean;
};
export type MyChapterReview = {
  id: string;
  rating: number | null;
  content: string;
  spoilerAll: boolean;
  visibility: "private" | "friends";
  updatedAt: string;
};
export type ChapterThread =
  | { visible: false }
  | {
      visible: true;
      /** Identifiant local du livre (pour `POST /api/notifications/read`). */
      bookId: string;
      mine: MyChapterReview | null;
      /** Mon avis publié, avec ses réponses (vu comme les autres). */
      myThread: DiscussionReview | null;
      items: DiscussionReview[];
      hasFriends: boolean;
      viewerTotal: number | null;
    };

const authorSelect = { id: true, name: true, handle: true, avatar: { select: { updatedAt: true } } } as const;
type AuthorRow = { id: string; name: string | null; handle: string | null; avatar: { updatedAt: Date } | null };
const toAuthor = (u: AuthorRow): DiscussionAuthor => ({
  id: u.id,
  name: u.name?.trim() || (u.handle ? `@${u.handle}` : "Un ami"),
  handle: u.handle,
  avatar: u.avatar && { updatedAt: u.avatar.updatedAt.toISOString() },
});
const edited = (a: Date, b: Date) => b.getTime() - a.getTime() > 1000;

/**
 * Discussion d'un chapitre pour un lecteur. Refus (chapitre non lu, livre non terminé) -> `{ visible: false }`,
 * sans aucune autre donnée. Seuls les avis publiés d'amis (hors blocages) et leurs réponses d'amis sont renvoyés.
 */
export async function getChapterThread(viewerId: string, bookId: string, chapter: number): Promise<ChapterThread> {
  const access = await viewerAccess(viewerId, bookId);
  if (!hasReadChapter(access, chapter)) return { visible: false };
  const friends = await friendIdsOf(viewerId);
  const allowed = new Set([viewerId, ...friends]);
  const rows = await db.chapterReview.findMany({
    where: {
      bookId,
      chapter,
      hiddenAt: null,
      OR: [{ userId: viewerId }, { userId: { in: friends }, visibility: "friends" }],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: MAX_FRIENDS + 1,
    include: {
      user: { select: authorSelect },
      comments: {
        where: { hiddenAt: null, authorId: { in: [...allowed] } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: COMMENTS_PER_REVIEW + 1,
        include: { author: { select: authorSelect }, parent: { select: { author: { select: { handle: true } } } } },
      },
    },
  });
  const totals = await db.bookChapters.findMany({
    where: { bookId, userId: { in: rows.map((r) => r.userId) } },
    select: { userId: true, total: true },
  });
  const totalOf = new Map(totals.map((t) => [t.userId, t.total]));

  const toThread = (r: (typeof rows)[number]): DiscussionReview => {
    const list = r.comments.slice(0, COMMENTS_PER_REVIEW).reverse();
    return {
      id: r.id,
      author: toAuthor(r.user),
      rating: r.rating,
      content: r.content,
      spoilerAll: r.spoilerAll,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      edited: edited(r.createdAt, r.updatedAt),
      authorTotal: totalOf.get(r.userId) ?? null,
      moreComments: r.comments.length > COMMENTS_PER_REVIEW,
      comments: list.map((c) => ({
        id: c.id,
        author: toAuthor(c.author),
        replyTo: c.parent?.author.handle ?? null,
        content: c.deletedAt ? "" : c.content,
        spoilerAll: c.spoilerAll,
        deleted: c.deletedAt !== null,
        mine: c.authorId === viewerId,
        createdAt: c.createdAt.toISOString(),
        edited: !c.deletedAt && edited(c.createdAt, c.updatedAt),
      })),
    };
  };

  const own = rows.find((r) => r.userId === viewerId) ?? null;
  return {
    visible: true,
    bookId,
    mine: own && {
      id: own.id,
      rating: own.rating,
      content: own.content,
      spoilerAll: own.spoilerAll,
      visibility: own.visibility === "friends" ? "friends" : "private",
      updatedAt: own.updatedAt.toISOString(),
    },
    myThread: own && own.visibility === "friends" ? toThread(own) : null,
    items: rows.filter((r) => r.userId !== viewerId).map(toThread),
    hasFriends: friends.length > 0,
    viewerTotal: access.total,
  };
}

/* ---------- Mon avis du chapitre ---------- */

async function requireRead(userId: string, bookId: string, chapter: number) {
  if (!hasReadChapter(await viewerAccess(userId, bookId), chapter))
    throw new DiscussionError("Marquez d'abord ce chapitre comme lu.", 409);
}

/**
 * Enregistre mon avis (upsert) et sa visibilité: `private` = brouillon, `friends` = publié.
 * Le premier passage à `friends` notifie chaque ami une seule fois (jamais deux notifications pour le même avis).
 */
export async function saveMyChapterReview(
  userId: string,
  bookId: string,
  chapter: number,
  input: { rating: number | null; content: string; spoilerAll: boolean; visibility: "private" | "friends" },
) {
  const { rating, content } = validateReview(input);
  await requireRead(userId, bookId, chapter);
  const before = await db.chapterReview.findUnique({
    where: { userId_bookId_chapter: { userId, bookId, chapter } },
    select: { visibility: true },
  });
  const publishing = input.visibility === "friends" && before?.visibility !== "friends";
  if (publishing) limitPublish(userId);
  const row = await db.chapterReview.upsert({
    where: { userId_bookId_chapter: { userId, bookId, chapter } },
    create: { userId, bookId, chapter, rating, content, spoilerAll: input.spoilerAll, visibility: input.visibility },
    update: { rating, content, spoilerAll: input.spoilerAll, visibility: input.visibility },
  });
  if (publishing) await notifyFriendsOfReview(userId, bookId, chapter, row.id);
  return row;
}

async function notifyFriendsOfReview(userId: string, bookId: string, chapter: number, chapterReviewId: string) {
  const friends = (await friendIdsOf(userId)).slice(0, MAX_FRIENDS);
  if (!friends.length) return;
  const already = await db.notification.findMany({
    where: { chapterReviewId, kind: "chapter_review", actorId: userId },
    select: { userId: true },
  });
  const done = new Set(already.map((n) => n.userId));
  const data = friends
    .filter((id) => !done.has(id))
    .map((id) => ({ userId: id, actorId: userId, kind: "chapter_review", bookId, chapter, chapterReviewId }));
  if (data.length) {
    await db.notification.createMany({ data });
    void pushNotify(data.map((d) => d.userId), "chapter_review", userId, bookId, chapter);
  }
}

/** Supprime mon avis du chapitre, ses réponses (cascade) et les notifications qui s'y rapportent. */
export async function deleteMyChapterReview(userId: string, bookId: string, chapter: number) {
  const row = await db.chapterReview.findUnique({ where: { userId_bookId_chapter: { userId, bookId, chapter } } });
  if (!row) throw missing();
  await db.$transaction([
    db.notification.deleteMany({ where: { chapterReviewId: row.id } }),
    db.chapterReview.delete({ where: { id: row.id } }),
  ]);
}

/* ---------- Réponses ---------- */

/** L'avis est-il visible par ce lecteur? Sinon 404 (on ne révèle pas son existence). */
async function visibleReview(viewerId: string, chapterReviewId: string) {
  const review = await db.chapterReview.findUnique({ where: { id: chapterReviewId } });
  if (!review || review.hiddenAt || review.visibility !== "friends") throw missing();
  if (review.userId !== viewerId) {
    const friends = await friendIdsOf(viewerId);
    if (!friends.includes(review.userId)) throw missing();
    if (!hasReadChapter(await viewerAccess(viewerId, review.bookId), review.chapter)) throw missing();
  }
  return review;
}

export async function addComment(
  userId: string,
  chapterReviewId: string,
  input: { content: string; spoilerAll: boolean; parentId?: string | null },
) {
  const content = validateComment(input.content);
  const review = await visibleReview(userId, chapterReviewId);
  let parent: { id: string; authorId: string } | null = null;
  if (input.parentId) {
    parent = await db.comment.findFirst({
      where: { id: input.parentId, chapterReviewId, hiddenAt: null },
      select: { id: true, authorId: true },
    });
    if (!parent) throw missing();
  }
  limitPublish(userId);
  const comment = await db.comment.create({
    data: { authorId: userId, chapterReviewId, parentId: parent?.id ?? null, content, spoilerAll: input.spoilerAll },
  });

  // Destinataires: l'auteur de l'avis, l'auteur du parent, les autres participants. Jamais soi-même; hors auteur
  // de l'avis, seulement des amis de celui qui répond (les autres ne verraient pas sa réponse).
  const participants = await db.comment.findMany({
    where: { chapterReviewId, deletedAt: null },
    distinct: ["authorId"],
    select: { authorId: true },
    take: MAX_FRIENDS * 2,
  });
  const [mine, theirs] = await Promise.all([friendIdsOf(userId), friendIdsOf(review.userId)]);
  const friends = new Set(mine);
  const circle = new Set([review.userId, ...theirs]); // ceux qui peuvent voir l'avis
  const recipients = new Set<string>();
  for (const id of [review.userId, parent?.authorId, ...participants.map((p) => p.authorId)]) {
    if (id && id !== userId && friends.has(id) && circle.has(id)) recipients.add(id);
  }
  if (recipients.size)
    await db.notification.createMany({
      data: [...recipients].map((id) => ({
        userId: id,
        actorId: userId,
        kind: "chapter_comment",
        bookId: review.bookId,
        chapter: review.chapter,
        chapterReviewId,
        commentId: comment.id,
      })),
    });
  if (recipients.size) void pushNotify([...recipients], "chapter_comment", userId, review.bookId, review.chapter);
  return comment;
}

async function ownComment(userId: string, commentId: string) {
  const c = await db.comment.findUnique({ where: { id: commentId } });
  if (!c || c.authorId !== userId || c.chapterReviewId === null) throw missing();
  return c;
}

export async function editComment(userId: string, commentId: string, input: { content: string; spoilerAll: boolean }) {
  const c = await ownComment(userId, commentId);
  if (c.deletedAt) throw missing();
  const content = validateComment(input.content);
  return db.comment.update({ where: { id: c.id }, data: { content, spoilerAll: input.spoilerAll } });
}

/** Suppression réelle sans réponses; sinon « Message supprimé » (contenu vidé, réponses conservées). */
export async function deleteComment(userId: string, commentId: string): Promise<"deleted" | "emptied"> {
  const c = await ownComment(userId, commentId);
  const replies = await db.comment.count({ where: { parentId: c.id } });
  if (replies > 0) {
    await db.$transaction([
      db.comment.update({ where: { id: c.id }, data: { deletedAt: new Date(), content: "", spoilerAll: false } }),
      db.notification.deleteMany({ where: { commentId: c.id } }),
    ]);
    return "emptied";
  }
  await db.$transaction([
    db.notification.deleteMany({ where: { commentId: c.id } }),
    db.comment.delete({ where: { id: c.id } }),
  ]);
  return "deleted";
}

/* ---------- Non-lus ---------- */

/**
 * Non-lus par chapitre: notifications non lues de ce livre, d'amis actuels (hors blocages), sur des avis encore
 * publiés, et SEULEMENT pour des chapitres lus par le destinataire (un chapitre non lu ne compte jamais).
 */
export async function getChapterUnread(userId: string, bookId: string): Promise<Record<number, number>> {
  const access = await viewerAccess(userId, bookId);
  if (!access.finished && access.readChapters.size === 0) return {};
  const friends = await friendIdsOf(userId);
  if (!friends.length) return {};
  const notes = await db.notification.findMany({
    where: { userId, bookId, readAt: null, kind: { in: [...CHAPTER_KINDS] }, actorId: { in: friends } },
    select: { chapter: true, chapterReviewId: true },
    take: 500,
  });
  const reviewIds = [...new Set(notes.map((n) => n.chapterReviewId).filter((id): id is string => !!id))];
  // Avis encore publiés, dont l'auteur est soi ou un ami actuel.
  const live = new Set(
    (
      await db.chapterReview.findMany({
        where: { id: { in: reviewIds }, visibility: "friends", hiddenAt: null, userId: { in: [userId, ...friends] } },
        select: { id: true },
      })
    ).map((r) => r.id),
  );
  const out: Record<number, number> = {};
  for (const n of notes) {
    if (n.chapter === null || !n.chapterReviewId || !live.has(n.chapterReviewId)) continue;
    if (!hasReadChapter(access, n.chapter)) continue;
    out[n.chapter] = (out[n.chapter] ?? 0) + 1;
  }
  return out;
}

/** Marque lues les notifications d'un chapitre (après affichage de la discussion). */
export async function markChapterThreadRead(userId: string, bookId: string, chapter: number) {
  if (!hasReadChapter(await viewerAccess(userId, bookId), chapter)) return 0;
  const { count } = await db.notification.updateMany({
    where: { userId, bookId, chapter, readAt: null, kind: { in: [...CHAPTER_KINDS] } },
    data: { readAt: new Date() },
  });
  return count;
}
