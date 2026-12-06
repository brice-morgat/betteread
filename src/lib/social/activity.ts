/**
 * Fil d'activité (lot 6). Événements fermés, sans texte d'avis ni chapitre. Émis UNIQUEMENT depuis des actions
 * de l'utilisateur dans l'application (jamais par la synchro ni l'import Goodreads, qui n'appellent pas ce module).
 */
import { db, type DbClient } from "../db";
import { currentYear } from "../goals";
import { getGoalProgress } from "../goalsDb";
import { bookHrefSync, type Status } from "../library";
import { friendIdsOf } from "./access";
import { decodeCursor, encodeCursor, olderThan } from "./notifications";

export const ACTIVITY_KINDS = ["started", "finished", "review_shared", "goal_reached"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
/** Visibles des amis seulement si l'auteur a choisi `activityVisibility = "friends"`. */
const OPT_IN_KINDS: ActivityKind[] = ["started", "finished", "goal_reached"];
export const FEED_PAGE = 20;
export const ACTIVITY_RETENTION_DAYS = 180;
const DAY = 86_400_000;
/** Un retour en arrière dans ce délai retire l'événement (erreur de manipulation). */
const UNDO_MS = DAY;

export type ActivityPayload = { rating?: number | null; year?: number };

/** `dedupeKey` est unique dans toute la table: il contient donc l'utilisateur. */
export function dedupeKeyFor(userId: string, kind: ActivityKind, bookId: string | null, year: number): string {
  switch (kind) {
    case "started":
      return `${userId}:started:${bookId}`;
    case "finished":
      return `${userId}:finished:${bookId}:${year}`;
    case "review_shared":
      return `review:${userId}:${bookId}`; // même clé que `sharedKey` (reviews.ts)
    case "goal_reached":
      return `${userId}:goal:${year}`;
  }
}

/** Seules les clés `rating` (0..5) et `year` (entier) passent: aucun texte ne peut entrer dans le payload. */
export function cleanPayload(p: ActivityPayload | undefined): string | null {
  const out: { rating?: number; year?: number } = {};
  if (typeof p?.rating === "number" && Number.isFinite(p.rating) && p.rating > 0 && p.rating <= 5) out.rating = p.rating;
  if (typeof p?.year === "number" && Number.isInteger(p.year)) out.year = p.year;
  return Object.keys(out).length ? JSON.stringify(out) : null;
}

function parsePayload(raw: string | null): { rating?: number; year?: number } {
  try {
    const v = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    return { rating: typeof v.rating === "number" ? v.rating : undefined, year: typeof v.year === "number" ? v.year : undefined };
  } catch {
    return {};
  }
}

/** Idempotent (upsert sur `dedupeKey`): rejouer ne duplique pas et ne rajeunit pas l'événement. */
export async function recordActivity(
  userId: string,
  kind: ActivityKind,
  bookId: string | null = null,
  payload?: ActivityPayload,
  client: DbClient = db,
) {
  const year = payload?.year ?? currentYear();
  const dedupeKey = dedupeKeyFor(userId, kind, bookId, year);
  await client.activity.upsert({
    where: { dedupeKey },
    create: { userId, kind, bookId, payload: cleanPayload(payload), dedupeKey },
    update: {},
  });
}

/** Supprime un événement de l'utilisateur; `maxAgeMs` limite aux événements récents. */
export async function removeActivity(userId: string, dedupeKey: string, maxAgeMs?: number, client: DbClient = db) {
  await client.activity.deleteMany({
    where: { userId, dedupeKey, ...(maxAgeMs ? { createdAt: { gt: new Date(Date.now() - maxAgeMs) } } : {}) },
  });
}

/** `goal_reached` une seule fois par année, au franchissement de la cible de l'année en cours. */
export async function checkGoalReached(userId: string, now: Date = new Date(), client: DbClient = db) {
  const year = currentYear(now);
  const progress = await getGoalProgress(userId, year, now, client);
  if (progress?.reached) await recordActivity(userId, "goal_reached", null, { year }, client);
}

/** À appeler après un changement de statut DEMANDÉ par l'utilisateur (route /api/library), jamais par la synchro. */
export async function onStatusChanged(userId: string, bookId: string, status: Status | null, client: DbClient = db) {
  const year = currentYear();
  const started = dedupeKeyFor(userId, "started", bookId, year);
  const finished = dedupeKeyFor(userId, "finished", bookId, year);
  if (status !== "reading") await removeActivity(userId, started, UNDO_MS, client);
  if (status !== "read") await removeActivity(userId, finished, UNDO_MS, client);
  if (status === "reading") await recordActivity(userId, "started", bookId, undefined, client);
  if (status === "read") {
    const review = await client.review.findUnique({ where: { userId_bookId: { userId, bookId } }, select: { rating: true } });
    await recordActivity(userId, "finished", bookId, { rating: review?.rating, year }, client);
    await checkGoalReached(userId, new Date(), client);
  }
}

/** Gabarits fixes: jamais de texte d'avis. */
export function activityText(kind: string, actor: string, title: string | null, year?: number): string {
  const book = title ? `« ${title} »` : "un livre";
  switch (kind) {
    case "started":
      return `${actor} a commencé ${book}`;
    case "finished":
      return `${actor} a terminé ${book}`;
    case "review_shared":
      return `${actor} a partagé son avis sur ${book}`;
    case "goal_reached":
      return `${actor} a atteint son objectif de lecture${year ? ` ${year}` : ""}`;
    default:
      return `${actor} a une nouvelle activité`;
  }
}

export type FeedItem = {
  id: string;
  kind: string;
  text: string;
  href: string;
  /** Lien « Voir son avis » si l'ami a partagé un avis sur ce livre. */
  reviewHref: string | null;
  rating: number | null;
  createdAt: string;
  actor: { id: string; handle: string | null; name: string | null; avatar: { updatedAt: Date } | null };
  book: { title: string; coverUrl: string | null } | null;
};

/**
 * Fil d'un lecteur: événements de ses amis (sans blocage), `started`/`finished`/`goal_reached` seulement si l'auteur
 * partage son activité, `review_shared` seulement si l'avis est TOUJOURS partagé. Trois requêtes hors amitiés.
 */
export async function listFeed(viewerId: string, cursorRaw?: string | null, client: DbClient = db) {
  await client.activity.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - ACTIVITY_RETENTION_DAYS * DAY) } } });
  const friends = await friendIdsOf(viewerId, client);
  if (!friends.length) return { items: [] as FeedItem[], nextCursor: null };
  const shared = await client.review.findMany({
    where: { userId: { in: friends }, visibility: { not: "private" } },
    select: { userId: true, bookId: true },
    take: 5000,
  });
  const sharedBy = new Map<string, string[]>();
  for (const r of shared) sharedBy.set(r.userId, [...(sharedBy.get(r.userId) ?? []), r.bookId]);
  const rows = await client.activity.findMany({
    where: {
      AND: [
        { userId: { in: friends } },
        {
          OR: [
            { kind: { in: OPT_IN_KINDS }, user: { activityVisibility: "friends" } },
            ...[...sharedBy].map(([userId, bookIds]) => ({ kind: "review_shared", userId, bookId: { in: bookIds } })),
          ],
        },
        olderThan(decodeCursor(cursorRaw)),
      ],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: FEED_PAGE + 1,
    include: {
      user: { select: { id: true, handle: true, name: true, avatar: { select: { updatedAt: true } } } },
      book: { include: { externalRefs: { select: { provider: true, externalId: true } } } },
    },
  });
  const page = rows.slice(0, FEED_PAGE);
  const items: FeedItem[] = page.map((r) => {
    const p = parsePayload(r.payload);
    const who = r.user.name || (r.user.handle ? `@${r.user.handle}` : "Un ami");
    const bookHref = r.book ? bookHrefSync(r.book) : null;
    const hasReview = !!r.bookId && !!sharedBy.get(r.userId)?.includes(r.bookId);
    const reviewHref = bookHref && hasReview ? `${bookHref}#avis-amis` : null;
    return {
      id: r.id,
      kind: r.kind,
      text: activityText(r.kind, who, r.book?.title ?? null, p.year),
      href: (r.kind === "review_shared" ? reviewHref : bookHref) ?? (r.user.handle ? `/u/${r.user.handle}` : "/feed"),
      reviewHref: r.kind === "review_shared" ? null : reviewHref,
      rating: r.kind === "finished" ? (p.rating ?? null) : null,
      createdAt: r.createdAt.toISOString(),
      actor: r.user,
      book: r.book ? { title: r.book.title, coverUrl: r.book.coverUrl } : null,
    };
  });
  const last = page[page.length - 1];
  return { items, nextCursor: rows.length > FEED_PAGE && last ? encodeCursor({ at: last.createdAt, id: last.id }) : null };
}
