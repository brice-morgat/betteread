import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { setChapterTitles } from "@/lib/chapters";
import { ensureBook } from "@/lib/library";
import { ProviderUnavailableError } from "@/lib/providers/http";
import { isOtherUser } from "@/lib/requestUser";
import { chaptersTitlesInput } from "@/lib/schemas";

/** Définit les titres personnalisés des chapitres de l'exemplaire de l'utilisateur connecté. */
export async function PUT(req: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (isOtherUser(req, session.user.id)) return NextResponse.json({ error: "Autre compte connecté" }, { status: 401 });
  const parsed = chaptersTitlesInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Requête invalide" }, { status: 400 });
  }
  let book;
  try {
    book = await ensureBook(parsed.data.ref);
  } catch (e) {
    if (e instanceof ProviderUnavailableError) return NextResponse.json({ error: e.message }, { status: 503 });
    throw e;
  }
  if (!book) return NextResponse.json({ error: "Livre introuvable" }, { status: 404 });
  try {
    const chapters = await setChapterTitles(session.user.id, book.id, parsed.data.titles);
    return NextResponse.json({ chapters });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erreur" }, { status: 400 });
  }
}
