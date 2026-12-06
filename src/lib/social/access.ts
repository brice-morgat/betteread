import { db, type DbClient } from "../db";

/** Plafonds du cercle (voir docs/specs/social.md 1.3). */
export const MAX_FRIENDS = 50;
export const MAX_ACTIVE_INVITES = 5;
export const FRIENDS_PAGE = 20;

/** Noms refusés comme pseudo: routes, rôles, mots qui prêtent à confusion. */
export const RESERVED_HANDLES = new Set([
  "admin", "administrator", "root", "me", "moi", "api", "app", "www", "support", "help", "aide", "system", "null",
  "undefined", "betteread", "betterread", "settings", "profile", "profil", "friends", "amis", "invite", "login",
  "register", "u", "social", "moderator", "staff", "anonymous",
]);

const HANDLE_RE = /^[a-z0-9_]{3,24}$/;

/** Minuscules, sans espaces autour (le format est ensuite vérifié par `isValidHandle`). */
export const normalizeHandle = (raw: string): string => raw.trim().toLowerCase();

/** Valide un pseudo DÉJÀ normalisé: les majuscules sont refusées (elles ne passent pas par `normalizeHandle`). */
export const isValidHandle = (handle: string): boolean => HANDLE_RE.test(handle) && !RESERVED_HANDLES.has(handle);

/** Ordre canonique d'une paire: `[low, high]`, pour qu'A-B et B-A soient la même ligne. */
export const orderPair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);

type Reader = Pick<DbClient, "friendship" | "block">;

/** Y a-t-il un blocage dans un sens ou dans l'autre entre ces deux comptes? */
export async function isBlockedEitherWay(a: string, b: string, client: Reader = db): Promise<boolean> {
  if (a === b) return false;
  const row = await client.block.findFirst({
    where: { OR: [{ blockerId: a, blockedId: b }, { blockerId: b, blockedId: a }] },
    select: { id: true },
  });
  return row !== null;
}

/** Amitié acceptée ET sans blocage. Un compte n'est jamais « ami » de lui-même ici (voir `canSeeProfile`). */
export async function areFriends(a: string, b: string, client: Reader = db): Promise<boolean> {
  if (a === b) return false;
  const [low, high] = orderPair(a, b);
  const row = await client.friendship.findUnique({
    where: { userLowId_userHighId: { userLowId: low, userHighId: high } },
    select: { status: true },
  });
  if (row?.status !== "accepted") return false;
  return !(await isBlockedEitherWay(a, b, client));
}

/** Identifiants des amis acceptés, hors blocages dans les deux sens. Borné (le plafond d'amis le garantit déjà). */
export async function friendIdsOf(userId: string, client: Reader = db): Promise<string[]> {
  const [rows, blocks] = await Promise.all([
    client.friendship.findMany({
      where: { status: "accepted", OR: [{ userLowId: userId }, { userHighId: userId }] },
      select: { userLowId: true, userHighId: true },
      take: MAX_FRIENDS * 4,
    }),
    client.block.findMany({
      where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
      select: { blockerId: true, blockedId: true },
      take: 1000,
    }),
  ]);
  const blocked = new Set(blocks.flatMap((b) => [b.blockerId, b.blockedId]));
  return rows
    .map((r) => (r.userLowId === userId ? r.userHighId : r.userLowId))
    .filter((id) => !blocked.has(id));
}

/** Profil visible: soi-même, ou un ami accepté sans blocage. Tout le reste reçoit une 404. */
export async function canSeeProfile(viewerId: string, targetId: string, client: Reader = db): Promise<boolean> {
  return viewerId === targetId || (await areFriends(viewerId, targetId, client));
}

/** Nombre d'amis acceptés (pour le plafond). */
export async function countFriends(userId: string, client: Reader = db): Promise<number> {
  return client.friendship.count({
    where: { status: "accepted", OR: [{ userLowId: userId }, { userHighId: userId }] },
  });
}
