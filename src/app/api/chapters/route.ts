import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { setChapterTotal } from "@/lib/chapters";
import { ensureBook } from "@/lib/library";
import { ProviderUnavailableError } from "@/lib/providers/http";
import { isOtherUser } from "@/lib/requestUser";
import { chaptersTotalInput } from "@/lib/schemas";

/** Définit (ou retire, avec `total: null`) le nombre de chapitres de l'exemplaire de l'utilisateur. */
export async function PUT(req: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (isOtherUser(req, session.user.id)) return NextResponse.json({ error: "Autre compte connecté" }, { status: 401 });
  const parsed = chaptersTotalInput.safeParse(await req.json().catch(() => null));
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
  const chapters = await setChapterTotal(session.user.id, book.id, parsed.data.total);
  return NextResponse.json({ chapters });
}
