import { db } from "@/lib/db";
import { social, missing } from "@/lib/social/http";
import { canSeeProfile } from "@/lib/social/access";
export const GET = (req: Request, ctx: { params: Promise<{userId:string}> }) => social(req,async id => {
  const { userId } = await ctx.params;
  if (!await canSeeProfile(id,userId)) throw missing();
  const avatar = await db.avatar.findUnique({ where:{userId} });
  if (!avatar) throw missing();
  return new Response(new Uint8Array(avatar.data), { headers: { "Content-Type":"image/jpeg","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff" } });
});
