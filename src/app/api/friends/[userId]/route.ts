import { removeFriend } from "@/lib/social/profiles";
import { social } from "@/lib/social/http";
export const DELETE = (req: Request, ctx: { params: Promise<{userId:string}> }) =>
  social(req, async id => removeFriend(id,(await ctx.params).userId));
