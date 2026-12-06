import { z } from "zod";
import { social, SocialError } from "@/lib/social/http";
import { addReviewComment, COMMENT_MAX, listReviewComments } from "@/lib/social/reviews";

/** Réponses aux avis finaux. Les discussions de chapitre ont leurs propres routes (/api/discussions). */
const input = z.object({
  target: z.object({ type: z.literal("review"), id: z.string().min(1).max(64) }),
  parentId: z.string().min(1).max(64).nullish(),
  content: z.string().max(COMMENT_MAX * 2),
  spoilerAll: z.boolean().optional(),
});

export const GET = (req: Request) =>
  social(req, async (id) => {
    const q = new URL(req.url).searchParams;
    const reviewId = q.get("reviewId");
    if (!reviewId) throw new SocialError("Requête invalide", 400);
    const take = Number(q.get("take")) || undefined;
    return listReviewComments(id, reviewId, { cursor: q.get("cursor"), reveal: q.get("reveal") === "1", take });
  });

export const POST = (req: Request) =>
  social(req, async (id) => {
    const parsed = input.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new SocialError("Requête invalide", 400);
    const { target, ...rest } = parsed.data;
    return addReviewComment(id, target.id, rest);
  });
