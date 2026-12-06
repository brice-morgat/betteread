import { after, NextResponse } from "next/server";
import { auth } from "@/auth";
import { setChapterRead } from "@/lib/chapters";
import { serverSync } from "@/lib/goodreadsServerSync";
import { ensureBook, getState } from "@/lib/library";
import { ProviderUnavailableError } from "@/lib/providers/http";
import { applyProgress } from "@/lib/progressSync";
import { isOtherUser } from "@/lib/requestUser";
import { chapterReadInput } from "@/lib/schemas";

/** Marque un chapitre lu / non lu (état absolu, rejouable). Marquer lu peut faire monter la progression. */
export async function PUT(req: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const userId = session.user.id;
  if (isOtherUser(req, userId)) return NextResponse.json({ error: "Autre compte connecté" }, { status: 401 });
  const parsed = chapterReadInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  const { ref, chapter, read } = parsed.data;

  let book;
  try {
    book = await ensureBook(ref);
  } catch (e) {
    if (e instanceof ProviderUnavailableError) return NextResponse.json({ error: e.message }, { status: 503 });
    throw e;
  }
  if (!book) return NextResponse.json({ error: "Livre introuvable" }, { status: 404 });

  const { state, percent } = await setChapterRead(userId, book.id, chapter, read);
  let sync: { queued: boolean; url: string } | null = null;
  if (percent !== null) {
    const pushed = await applyProgress(userId, book.id, { percent });
    sync = pushed.sync;
    // Après la réponse: l'écran n'attend pas Goodreads.
    if (pushed.pushByServer) after(() => serverSync(userId, "push"));
  }
  return NextResponse.json({ chapters: state, library: await getState(userId, book.id), sync });
}
