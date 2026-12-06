/** Gamification: accès base. Tout est recalculé depuis les sources; seuls Challenge/ChallengeMember/GameProfile sont écrits. */
import { db, type DbClient } from "../db";
import { areFriends, friendIdsOf } from "../social/access";
import { boardCache, clearLeaderboardCache } from "./boardCache";
import { rankingCircle } from "../socialAdapter";
import {
  MAX_MEMBERS, challengeValue, computeChallengeProgress, defaultTitle, retryRange, suggestions, validateChallenge,
  type ChallengeDraft,
} from "./challenges";
import { sumDays, type GameSources } from "./days";
import { buildLedger, xpBetween, type Ledger } from "./ledger";
import { availableCriteria, rankRows, windowAround, type Criterion } from "./leaderboard";
import { localDayKey, rankRange, type RankPeriod } from "./periods";

export class GameError extends Error {
  constructor(message: string, public status = 400, public code?: string) { super(message); }
}

/** Écart de 2 min entre l'ajout à « lu » et la date de fin: marque d'une fin de livre faite dans l'appli (pas d'un import). */
const IN_APP_WINDOW_MS = 120_000;

export async function getProfile(userId: string, client: DbClient = db) {
  const p = await client.gameProfile.findUnique({ where: { userId } });
  return { enabled: p?.enabled !== false, rankOptIn: p?.enabled !== false && p?.rankOptIn === true, dailyGoalMin: p?.dailyGoalMin ?? null };
}

export async function loadSources(userId: string, client: DbClient = db): Promise<GameSources> {
  const [sessions, chapters, readItems, progress, reviews, notes, members, profile] = await Promise.all([
    client.readingSession.findMany({ where: { userId }, select: { id: true, bookId: true, startedAt: true, durationSec: true, source: true, createdAt: true, startPage: true, endPage: true, pages: true } }),
    client.chapterRead.findMany({ where: { userId }, select: { bookId: true, chapter: true, readAt: true } }),
    client.shelfItem.findMany({ where: { shelf: { userId, kind: "read" } }, select: { bookId: true, addedAt: true, book: { select: { pageCount: true } } } }),
    client.readingProgress.findMany({ where: { userId, finishedAt: { not: null } }, select: { bookId: true, finishedAt: true } }),
    client.review.findMany({ where: { userId }, select: { bookId: true, content: true, createdAt: true } }),
    client.readingNote.findMany({ where: { userId }, select: { id: true, content: true, createdAt: true } }),
    client.challengeMember.findMany({ where: { userId, status: "accepted", doneAt: { not: null } }, select: { challengeId: true, doneAt: true, challenge: { select: { scope: true } } } }),
    client.gameProfile.findUnique({ where: { userId }, select: { dailyGoalMin: true } }),
  ]);
  const finishedAt = new Map(progress.map((p) => [p.bookId, p.finishedAt]));
  return {
    sessions,
    chapters,
    finished: readItems.map((i) => {
      const f = finishedAt.get(i.bookId) ?? null;
      return { bookId: i.bookId, addedAt: i.addedAt, finishedAt: f, pageCount: i.book.pageCount, inApp: !!f && Math.abs(+f - +i.addedAt) <= IN_APP_WINDOW_MS };
    }),
    reviews: reviews.map((r) => ({ bookId: r.bookId, length: r.content.trim().length, createdAt: r.createdAt })),
    notes: notes.map((n) => ({ id: n.id, length: n.content.trim().length, createdAt: n.createdAt })),
    challenges: members.map((m) => ({ id: m.challengeId, doneAt: m.doneAt!, friends: m.challenge.scope === "friends" })),
    dailyGoalMin: profile?.dailyGoalMin ?? null,
  };
}

export async function getLedger(userId: string, now = new Date(), client: DbClient = db): Promise<Ledger> {
  return buildLedger(await loadSources(userId, client), localDayKey(now));
}

/** Résumé de jeu (niveau, badges, derniers gains). `enabled = false`: l'XP reste comptée, rien n'est montré. */
export async function getGameSummary(userId: string, now = new Date(), client: DbClient = db) {
  const [profile, ledger] = await Promise.all([getProfile(userId, client), getLedger(userId, now, client)]);
  const recent = [...ledger.events].filter((e) => e.xp > 0 || e.rawXp > 0).sort((a, b) => b.at - a.at).slice(0, 20);
  return { enabled: profile.enabled, rankOptIn: profile.rankOptIn, level: ledger.level, streak: ledger.streak, counters: ledger.counters, earned: ledger.earned, recent };
}

// ---------- Défis ----------

const ACTIVE = (userId: string, today: string) => ({
  userId, status: "accepted", challenge: { archivedAt: null, endDay: { gte: today } }, doneAt: null,
});

/** Défis de l'utilisateur (acceptés, puis invitations), progression calculée et réussite figée à la lecture. */
export async function listChallenges(userId: string, now = new Date(), client: DbClient = db) {
  const today = localDayKey(now);
  const memberships = await client.challengeMember.findMany({
    where: { userId, status: { in: ["accepted", "invited"] }, challenge: { archivedAt: null } },
    include: { challenge: { include: { members: { where: { status: { in: ["accepted", "invited"] } }, include: { user: { select: { id: true, handle: true, name: true, gameProfile: true } } } } } } },
    orderBy: { joinedAt: "desc" },
    take: 100,
  });
  const ledgers = new Map<string, Ledger>();
  const ledgerOf = async (id: string) => {
    let l = ledgers.get(id);
    if (!l) ledgers.set(id, (l = await getLedger(id, now, client)));
    return l;
  };
  const out = [];
  for (const m of memberships) {
    const c = m.challenge;
    const mine = await ledgerOf(userId);
    let value = challengeValue(c, mine.days);
    let doneAt = m.doneAt;
    if (m.status === "accepted" && !doneAt && value >= c.target) {
      doneAt = now;
      // Réussite figée: une séance supprimée ensuite ne la retire pas.
      await client.challengeMember.updateMany({ where: { id: m.id, doneAt: null }, data: { doneAt } });
      if (c.scope === "personal") await client.challenge.updateMany({ where: { id: c.id, doneAt: null }, data: { doneAt } });
    }
    if (m.status !== "accepted") value = 0;
    const progress = computeChallengeProgress({ ...c, doneAt }, value, today);
    let members: { alias: string; me: boolean; percent: number | null; done: boolean; status: string }[] = [];
    if (c.scope === "friends" && m.status === "accepted") {
      for (const other of c.members) {
        const me = other.userId === userId;
        const shares = me || (other.user.gameProfile?.enabled !== false && other.user.gameProfile?.rankOptIn === true) || ["books", "chapters", "streak"].includes(c.metric);
        const v = other.status === "accepted" && shares ? challengeValue(c, (await ledgerOf(other.userId)).days) : null;
        members.push({
          alias: me ? "Moi" : other.user.handle ?? other.user.name ?? "Lecteur", me, status: other.status,
          percent: v === null ? null : Math.floor((v / c.target) * 100), done: !!other.doneAt || (v ?? 0) >= c.target,
        });
      }
      members = members.sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1) || a.alias.localeCompare(b.alias, "fr", { sensitivity: "base" }));
    }
    out.push({
      id: c.id, title: c.title, metric: c.metric, target: c.target, dailyMin: c.dailyMin, periodKind: c.periodKind,
      startDay: c.startDay, endDay: c.endDay, scope: c.scope, owner: c.ownerId === userId, status: m.status, doneAt, progress, members,
    });
  }
  return out;
}
export type ChallengeView = Awaited<ReturnType<typeof listChallenges>>[number];

export interface CreateInput extends ChallengeDraft { scope?: "personal" | "friends"; memberIds?: string[] }

export async function createChallenge(userId: string, input: CreateInput, now = new Date(), client: DbClient = db) {
  const today = localDayKey(now);
  const active = await client.challengeMember.count({ where: ACTIVE(userId, today) });
  const error = validateChallenge(input, today, active);
  if (error) throw new GameError(error);
  const scope = input.scope === "friends" ? "friends" : "personal";
  const invited = [...new Set(input.memberIds ?? [])].filter((id) => id !== userId);
  if (scope === "personal" && invited.length) throw new GameError("Un défi personnel n'a pas d'invités.");
  if (scope === "friends") {
    if (!invited.length) throw new GameError("Choisissez au moins un ami.");
    if (invited.length + 1 > MAX_MEMBERS) throw new GameError(`Un défi réunit au plus ${MAX_MEMBERS} participants.`);
    for (const id of invited) if (!(await areFriends(userId, id, client))) throw new GameError("Seuls vos amis peuvent être invités.");
  }
  return client.challenge.create({
    data: {
      ownerId: userId, title: input.title?.trim() || defaultTitle(input.metric, input.target, input.periodKind, input.dailyMin),
      metric: input.metric, target: input.target, dailyMin: input.metric === "dayswithmin" ? input.dailyMin ?? null : null,
      periodKind: input.periodKind, startDay: input.startDay, endDay: input.endDay, scope,
      members: { create: [{ userId, status: "accepted" }, ...invited.map((id) => ({ userId: id, status: "invited" }))] },
    },
  });
}

export function createSuggested(userId: string, key: string, now = new Date(), client: DbClient = db) {
  const s = suggestions(localDayKey(now)).find((x) => x.key === key);
  if (!s) throw new GameError("Suggestion inconnue.");
  return createChallenge(userId, { title: s.title, metric: s.metric, target: s.target, dailyMin: s.dailyMin ?? null, periodKind: s.periodKind, startDay: s.startDay, endDay: s.endDay }, now, client);
}

async function owned(userId: string, id: string, client: DbClient) {
  const c = await client.challenge.findFirst({ where: { id, ownerId: userId }, include: { members: { where: { status: { in: ["accepted", "invited"] } } } } });
  if (!c) throw new GameError("Défi introuvable.", 404);
  return c;
}

export async function archiveChallenge(userId: string, id: string, client: DbClient = db) {
  await owned(userId, id, client);
  await client.challenge.update({ where: { id }, data: { archivedAt: new Date() } });
}

/** Suppression idempotente (les membres partent avec le défi). */
export async function deleteChallenge(userId: string, id: string, client: DbClient = db) {
  await client.challenge.deleteMany({ where: { id, ownerId: userId } });
}

/** « Réessayer »: recrée le défi sur la période suivante et archive l'ancien. */
export async function retryChallenge(userId: string, id: string, now = new Date(), client: DbClient = db) {
  const c = await owned(userId, id, client);
  const range = retryRange(c, localDayKey(now));
  const created = await createChallenge(userId, {
    title: c.title, metric: c.metric, target: c.target, dailyMin: c.dailyMin, periodKind: c.periodKind, ...range,
    scope: c.scope === "friends" ? "friends" : "personal", memberIds: c.scope === "friends" ? c.members.map((m) => m.userId) : [],
  }, now, client);
  await client.challenge.update({ where: { id }, data: { archivedAt: now } });
  return created;
}

/** Accepter, refuser ou quitter un défi entre amis. */
export async function respondChallenge(userId: string, id: string, action: "accept" | "decline" | "leave", now = new Date(), client: DbClient = db) {
  const m = await client.challengeMember.findUnique({ where: { challengeId_userId: { challengeId: id, userId } }, include: { challenge: true } });
  if (!m || m.challenge.archivedAt) throw new GameError("Défi introuvable.", 404);
  if (m.challenge.ownerId === userId) throw new GameError("Le créateur ne peut que supprimer ou archiver son défi.");
  if (action === "accept") {
    if (m.status !== "invited") return m;
    if (!(await areFriends(userId, m.challenge.ownerId, client))) throw new GameError("Défi introuvable.", 404);
    const active = await client.challengeMember.count({ where: ACTIVE(userId, localDayKey(now)) });
    if (active >= 10) throw new GameError("Termine ou archive un défi avant d'en rejoindre un.");
  }
  const status = action === "accept" ? "accepted" : action === "decline" ? "declined" : "left";
  return client.challengeMember.update({ where: { id: m.id }, data: { status } });
}

/** Amis invitables (identifiant + nom affiché). */
export async function invitableFriends(userId: string, client: DbClient = db) {
  const ids = await friendIdsOf(userId, client);
  if (!ids.length) return [];
  const users = await client.user.findMany({ where: { id: { in: ids } }, select: { id: true, handle: true, name: true } });
  return users.map((u) => ({ id: u.id, label: u.handle ?? u.name ?? "Ami" })).sort((a, b) => a.label.localeCompare(b.label, "fr"));
}

// ---------- Classement ----------

export interface BoardRow { key: string; alias: string; value: number; secondary: number; me: boolean; rank: number | null; tie: boolean; gapBefore?: boolean }

const cache = boardCache as Map<string, { at: number; data: Board }>;
type Board = { criteria: Criterion[]; rows: BoardRow[]; me: BoardRow | null; total: number; start: string; end: string };

/**
 * Classement des amis acceptés ayant choisi d'y participer (et du viewer). Jamais d'email ni d'identifiant interne:
 * la clé d'un ami est son pseudo social (ou un rang opaque).
 */
export async function getLeaderboard(viewerId: string, criterion: Criterion, kind: RankPeriod, anchor: string): Promise<Board> {
  const profile = await getProfile(viewerId);
  if (!profile.rankOptIn) throw new GameError("Active le classement pour le consulter.", 403, "optin-required");
  const id = `${viewerId}|${criterion}|${kind}|${anchor}`;
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < 30_000) return hit.data;
  const criteria = availableCriteria(true);
  const { start, end } = rankRange(kind, anchor);
  const circle = await rankingCircle(viewerId);
  const inputs = [];
  let n = 0;
  for (const p of circle) {
    const ledger = await getLedger(p.id);
    const t = sumDays(ledger.days.values(), start, end);
    const xp = kind === "all" ? ledger.totalXp : xpBetween(ledger.events, start, end);
    const values: Record<Criterion, [number, number]> = {
      time: [t.rankSeconds, t.pages], books: [t.rankBooks, t.rankSeconds], pages: [t.pages, t.rankSeconds], xp: [xp, t.rankSeconds],
    };
    const me = p.id === viewerId;
    inputs.push({ key: me ? "moi" : p.handle ?? `ami-${++n}`, alias: me ? p.handle ?? p.name ?? "Moi" : p.handle ?? p.name ?? "Lecteur", value: values[criterion][0], secondary: values[criterion][1], me });
  }
  const ranked = rankRows(inputs);
  const meIndex = ranked.findIndex((r) => r.me);
  const data = { criteria, rows: windowAround(ranked, meIndex), me: ranked[meIndex] ?? null, total: ranked.length, start, end };
  cache.set(id, { at: Date.now(), data });
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
  return data;
}

export async function setGameSettings(userId: string, patch: { enabled?: boolean; rankOptIn?: boolean; dailyGoalMin?: number | null }, client: DbClient = db) {
  const current = await getProfile(userId, client);
  const data = { ...patch };
  if (data.enabled === false) data.rankOptIn = false;
  if (data.rankOptIn && (data.enabled ?? current.enabled) === false) throw new GameError("Active la gamification pour rejoindre le classement.");
  clearLeaderboardCache();
  return client.gameProfile.upsert({ where: { userId }, create: { userId, ...data }, update: data });
}
