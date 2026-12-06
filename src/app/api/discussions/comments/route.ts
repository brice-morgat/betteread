import { z } from "zod";
import { addComment, MAX_COMMENT } from "@/lib/social/discussions";
import { body, run } from "../run";

const input = z.object({
  chapterReviewId: z.string().min(1).max(64),
  parentId: z.string().min(1).max(64).nullish(),
  content: z.string().max(MAX_COMMENT),
  spoilerAll: z.boolean().default(false),
});

/** Répondre à un avis de chapitre (ou à une réponse de ce fil). 404 si l'avis n'est pas visible. */
export const POST = (req: Request) =>
  run(req, async (userId) => {
    const { chapterReviewId, ...rest } = await body(req, input);
    const comment = await addComment(userId, chapterReviewId, rest);
    return { ok: true, id: comment.id };
  });
