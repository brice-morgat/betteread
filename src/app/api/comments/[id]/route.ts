import { z } from "zod";
import { social, SocialError } from "@/lib/social/http";
import { COMMENT_MAX, deleteComment, editComment } from "@/lib/social/reviews";

const input = z.object({ content: z.string().max(COMMENT_MAX * 2), spoilerAll: z.boolean().optional() });
type Ctx = { params: Promise<{ id: string }> };

export const PATCH = (req: Request, ctx: Ctx) =>
  social(req, async (id) => {
    const parsed = input.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new SocialError("Requête invalide", 400);
    return editComment(id, (await ctx.params).id, parsed.data);
  });

export const DELETE = (req: Request, ctx: Ctx) => social(req, async (id) => deleteComment(id, (await ctx.params).id));
