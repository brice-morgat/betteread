import { z } from "zod";
import {
  deleteMyChapterReview,
  getChapterThread,
  MAX_CHAPTER_REVIEW,
  saveMyChapterReview,
} from "@/lib/social/discussions";
import { body, bookIdOf, chapterKey, invalid, run } from "./run";

const query = (req: Request) => {
  const params = new URL(req.url).searchParams;
  const parsed = chapterKey.safeParse({ ref: params.get("ref"), chapter: params.get("chapter") });
  if (!parsed.success) throw invalid();
  return parsed.data;
};

/** Discussion d'un chapitre: `{ visible: false }` tant que le chapitre n'est pas lu (aucune autre donnée). */
export const GET = (req: Request) =>
  run(req, async (userId) => {
    const { ref, chapter } = query(req);
    return getChapterThread(userId, await bookIdOf(ref), chapter);
  });

const reviewInput = chapterKey.extend({
  rating: z.number().min(0.25).max(5).nullable(),
  content: z.string().max(MAX_CHAPTER_REVIEW),
  spoilerAll: z.boolean().default(false),
  visibility: z.enum(["private", "friends"]),
});

/** Mon avis du chapitre: brouillon (`private`) ou publié aux amis (`friends`). */
export const PUT = (req: Request) =>
  run(req, async (userId) => {
    const { ref, chapter, ...input } = await body(req, reviewInput);
    const row = await saveMyChapterReview(userId, await bookIdOf(ref), chapter, input);
    return { ok: true, visibility: row.visibility };
  });

export const DELETE = (req: Request) =>
  run(req, async (userId) => {
    const { ref, chapter } = query(req);
    await deleteMyChapterReview(userId, await bookIdOf(ref), chapter);
    return { ok: true };
  });
