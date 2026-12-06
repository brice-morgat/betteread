import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { addTag, listTags, removeTag, tagInput } from "@/lib/bookTags";
import { ensureBook } from "@/lib/library";
import { ProviderUnavailableError } from "@/lib/providers/http";
import { isOtherUser } from "@/lib/requestUser";

/** Ajoute ou retire un trope du catalogue sur l'exemplaire de l'utilisateur connecté. */
export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const userId = session.user.id;
  if (isOtherUser(req, userId)) return NextResponse.json({ error: "Autre compte connecté" }, { status: 401 });

  const parsed = tagInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  const { action, ref, slug } = parsed.data;

  try {
    const book = await ensureBook(ref);
    if (!book) return NextResponse.json({ error: "Livre introuvable" }, { status: 404 });
    if (action === "add") await addTag(userId, book.id, slug);
    else await removeTag(userId, book.id, slug);
    return NextResponse.json({ tags: await listTags(userId, book.id) });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Erreur";
    return NextResponse.json({ error: msg }, { status: e instanceof ProviderUnavailableError ? 503 : 400 });
  }
}
