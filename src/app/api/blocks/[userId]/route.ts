import { db } from "@/lib/db";
import { social } from "@/lib/social/http";
export const DELETE = (req: Request, ctx: { params: Promise<{userId:string}> }) => social(req,async blockerId => {
  await db.block.deleteMany({ where: { blockerId,blockedId:(await ctx.params).userId } });
  return {ok:true};
});
