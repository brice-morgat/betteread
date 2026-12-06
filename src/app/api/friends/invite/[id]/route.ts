import { db } from "@/lib/db";
import { social } from "@/lib/social/http";
export const DELETE = (req: Request, ctx: { params: Promise<{id:string}> }) => social(req,async inviterId => {
  await db.friendInvite.deleteMany({ where: { inviterId, id: (await ctx.params).id, usedAt: null } });
  return { ok:true };
});
