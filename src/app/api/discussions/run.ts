import { z } from "zod";
import { findBook } from "@/lib/library";
import { MAX_CHAPTERS } from "@/lib/chaptersCore";
import { bookRef } from "@/lib/schemas";
import { DiscussionError } from "@/lib/social/discussions";
import { social, SocialError } from "@/lib/social/http";

export const chapterKey = z.object({ ref: bookRef, chapter: z.coerce.number().int().min(1).max(MAX_CHAPTERS) });

export const invalid = () => new SocialError("Requête invalide", 400);

/** Session + isOtherUser (via `social`), erreurs du module traduites en statuts HTTP, réponses non mises en cache. */
export const run = (req: Request, action: (userId: string) => Promise<unknown>) =>
  social(req, async (userId) => {
    try {
      return await action(userId);
    } catch (e) {
      if (e instanceof DiscussionError) throw new SocialError(e.message, e.status);
      throw e;
    }
  });

/** Livre déjà connu localement (une discussion suppose un chapitre lu, donc un livre en base); sinon 404. */
export async function bookIdOf(ref: string) {
  const book = await findBook(ref);
  if (!book) throw new SocialError("Livre introuvable", 404);
  return book.id;
}

export async function body<T extends z.ZodTypeAny>(req: Request, schema: T): Promise<z.infer<T>> {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw invalid();
  return parsed.data;
}
