import { after, NextResponse } from "next/server";
import { auth } from "@/auth";
import { serverSync } from "@/lib/goodreadsServerSync";
import { hasSession } from "@/lib/goodreadsSession";
import { ensureBook } from "@/lib/library";
import { ProviderUnavailableError } from "@/lib/providers/http";
import { isOtherUser } from "@/lib/requestUser";
import { getReview, saveReview } from "@/lib/notes";
import { reviewInput } from "@/lib/schemas";
import { enqueueRating, enqueueReview, syncPageFor } from "@/lib/syncOps";

export async function PUT(req: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (isOtherUser(req, session.user.id)) return NextResponse.json({ error: "Autre compte connecté" }, { status: 401 });
  const parsed = reviewInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Requête invalide" }, { status: 400 });
  }
  let book;
  try {
    book = await ensureBook(parsed.data.ref);
  } catch (e) {
    // 503: la file hors ligne garde l'écriture et réessaiera.
    if (e instanceof ProviderUnavailableError) return NextResponse.json({ error: e.message }, { status: 503 });
    throw e;
  }
  if (!book) return NextResponse.json({ error: "Livre introuvable" }, { status: 404 });
  const previous = await getReview(session.user.id, book.id);
  const before = previous?.rating ?? null;
  const review = await saveReview(session.user.id, book.id, {
    rating: parsed.data.rating,
    content: parsed.data.content,
  });
  // Seul un changement de note part vers Goodreads (le texte de l'avis n'est pas envoyé).
  const queued = parsed.data.rating !== before && (await enqueueRating(session.user.id, book.id, parsed.data.rating));
  const userId = session.user.id;
  const textChanged = parsed.data.content.trim() !== (previous?.content ?? "").trim();
  const queuedText = textChanged && (await enqueueReview(userId, book.id, parsed.data.content));
  const server = (queued || queuedText) && (await hasSession(userId));
  if (server) after(() => serverSync(userId, "push"));
  const sync = queued && !server ? { queued, url: await syncPageFor(book.id) } : null;
  return NextResponse.json({ review, sync });
}
