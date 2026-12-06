import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { ensureBook } from "@/lib/library";
import { ProviderUnavailableError } from "@/lib/providers/http";
import { isOtherUser } from "@/lib/requestUser";
import { createNote, listNotes } from "@/lib/notes";
import { noteInput } from "@/lib/schemas";

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (isOtherUser(req, session.user.id)) return NextResponse.json({ error: "Autre compte connecté" }, { status: 401 });
  const parsed = noteInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Requête invalide" }, { status: 400 });
  }
  const { ref, ...data } = parsed.data;
  let book;
  try {
    book = await ensureBook(ref);
  } catch (e) {
    // 503: la file hors ligne garde l'écriture et réessaiera.
    if (e instanceof ProviderUnavailableError) return NextResponse.json({ error: e.message }, { status: 503 });
    throw e;
  }
  if (!book) return NextResponse.json({ error: "Livre introuvable" }, { status: 404 });
  try {
    await createNote(session.user.id, book.id, data);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Erreur" }, { status: 409 });
  }
  return NextResponse.json({ notes: await listNotes(session.user.id, book.id) }, { status: 201 });
}
