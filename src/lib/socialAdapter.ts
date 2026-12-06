import { db } from "./db";
import { friendIdsOf } from "./social/access";

/** Le classement est privé, y compris si un ami masque ensuite la gamification. */
export async function rankingCircle(userId: string) {
  const ids = await friendIdsOf(userId);
  return db.user.findMany({
    where: { id: { in: [userId, ...ids] }, gameProfile: { is: { enabled: true, rankOptIn: true } } },
    select: { id: true, handle: true, name: true },
  });
}
