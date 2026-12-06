import { findBook } from "@/lib/library";
import { social } from "@/lib/social/http";
import { listFriendReviews } from "@/lib/social/reviews";

/** GET ?ref=&cursor=&id=&reveal=1: avis partagés des amis; texte seulement si livre terminé ou révélé (règle 1.2). */
export const GET = (req: Request) =>
  social(req, async (id) => {
    const q = new URL(req.url).searchParams;
    const book = await findBook(q.get("ref") ?? "");
    if (!book) return { items: [], nextCursor: null, finished: false };
    return listFriendReviews(id, book.id, { cursor: q.get("cursor"), id: q.get("id"), reveal: q.get("reveal") === "1" });
  });
