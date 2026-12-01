import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { ensureBook } from "@/lib/library";
import { saveReview } from "@/lib/notes";
import { reviewInput } from "@/lib/schemas";

export async function PUT(req: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const parsed = reviewInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Requête invalide" }, { status: 400 });
  }
  const book = await ensureBook(parsed.data.ref);
  if (!book) return NextResponse.json({ error: "Livre introuvable" }, { status: 404 });
  const review = await saveReview(session.user.id, book.id, {
    rating: parsed.data.rating,
    content: parsed.data.content,
  });
  return NextResponse.json({ review });
}
