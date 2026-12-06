import { db } from "../db";
import { countFriends, friendIdsOf, isBlockedEitherWay, MAX_ACTIVE_INVITES, MAX_FRIENDS, orderPair } from "./access";
import { createHash, randomBytes } from "node:crypto";
import { missing, SocialError } from "./http";
import { clearLeaderboardCache } from "../game/boardCache";

export const profileFields = { id: true, handle: true, name: true, bio: true, avatar: { select: { updatedAt: true } } } as const;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");
export const ownProfile = (id: string) => db.user.findUniqueOrThrow({ where: { id }, select: { ...profileFields, activityVisibility: true } });
export const activeInvites = (inviterId: string) => ({ inviterId, usedAt: null, expiresAt: { gt: new Date() } });
export async function createInvite(id: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + 7 * 86400_000);
  await db.$transaction(async tx => {
    const user = await tx.user.findUniqueOrThrow({ where: { id }, select: { handle: true } });
    if (!user.handle) throw new SocialError("Choisissez d’abord votre pseudo.", 400);
    if (await countFriends(id, tx) >= MAX_FRIENDS) throw new SocialError("Limite d’amis atteinte.", 409);
    if (await tx.friendInvite.count({ where: activeInvites(id) }) >= MAX_ACTIVE_INVITES)
      throw new SocialError("Vous avez déjà cinq invitations actives.", 409);
    await tx.friendInvite.create({ data: { inviterId: id, tokenHash: hash(token), expiresAt } });
  });
  return { token, expiresAt };
}
export async function previewInvite(token: string, id: string) {
  const invite = await db.friendInvite.findUnique({ where: { tokenHash: hash(token) }, select: {
    expiresAt: true, usedAt: true, inviterId: true, inviter: { select: { name: true, handle: true } },
  } });
  if (!invite || invite.usedAt || invite.expiresAt <= new Date() || await isBlockedEitherWay(id, invite.inviterId)) throw missing();
  return invite.inviter;
}
export async function acceptInvite(token: string, id: string) {
  return db.$transaction(async tx => {
    const invite = await tx.friendInvite.findUnique({ where: { tokenHash: hash(token) } });
    if (!invite || await isBlockedEitherWay(id, invite.inviterId, tx)) throw missing();
    const [userLowId, userHighId] = orderPair(id, invite.inviterId);
    const where = { userLowId_userHighId: { userLowId, userHighId } };
    if (invite.usedById === id && await tx.friendship.findUnique({ where })) return { accepted: true };
    if (invite.usedAt || invite.expiresAt <= new Date()) throw missing();
    if (invite.inviterId === id) throw new SocialError("Cette invitation vous appartient.", 400);
    if (!(await tx.user.findUniqueOrThrow({ where: { id }, select: { handle: true } })).handle)
      throw new SocialError("Choisissez d’abord votre pseudo.", 400);
    if (!await tx.friendship.findUnique({ where })) {
      if (await countFriends(id, tx) >= MAX_FRIENDS || await countFriends(invite.inviterId, tx) >= MAX_FRIENDS)
        throw new SocialError("Limite d’amis atteinte.", 409);
      await tx.friendship.create({ data: { userLowId, userHighId, requestedById: invite.inviterId } });
    }
    await tx.friendInvite.update({ where: { id: invite.id }, data: { usedAt: new Date(), usedById: id } });
    return { accepted: true };
  });
}
export async function friendsPage(id: string, cursor?: string | null) {
  const allowed = await friendIdsOf(id);
  const items = await db.user.findMany({ where: { id: { in: allowed }, ...(cursor ? { handle: { gt: cursor } } : {}) },
    orderBy: { handle: "asc" }, select: profileFields, take: 21 });
  return { items: items.slice(0,20), next: items.length > 20 ? items[19].handle : null };
}
export async function removeFriend(id: string, otherId: string, block = false) {
  if (id === otherId) throw missing();
  const [userLowId,userHighId] = orderPair(id,otherId);
  await db.$transaction(async tx => {
    const removed = await tx.friendship.deleteMany({ where: { userLowId,userHighId } });
    if (!removed.count) throw missing();
    if (block) await tx.block.upsert({ where: { blockerId_blockedId: { blockerId: id, blockedId: otherId } },
      create: { blockerId: id, blockedId: otherId }, update: {} });
  });
  clearLeaderboardCache();
  return { ok: true };
}
