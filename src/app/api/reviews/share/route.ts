import { z } from "zod";
import { findBook } from "@/lib/library";
import { bookRef } from "@/lib/schemas";
import { missing, social, SocialError } from "@/lib/social/http";
import { setReviewSharing } from "@/lib/social/reviews";

/** Partage local de l'avis (aucune file Goodreads). PUT /api/reviews reste seul à écrire la note et le texte. */
const input = z.object({ ref: bookRef, visibility: z.enum(["private", "friends"]), spoilerAll: z.boolean().optional() });

export const PATCH = (req: Request) =>
  social(req, async (id) => {
    const parsed = input.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new SocialError("Requête invalide", 400);
    const book = await findBook(parsed.data.ref);
    if (!book) throw missing();
    return setReviewSharing(id, book.id, parsed.data);
  });
