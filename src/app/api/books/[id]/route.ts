import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { loadBook } from "@/lib/bookFallback";
import { ProviderUnavailableError } from "@/lib/providers/http";
import { customLists, getStateForMerged } from "@/lib/library";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^(isbn|ol|gb)_[A-Za-z0-9_-]+$/.test(id)) {
    return NextResponse.json({ error: "Identifiant invalide" }, { status: 400 });
  }
  const session = await auth();
  let book;
  try {
    book = await loadBook(id);
  } catch (e) {
    if (e instanceof ProviderUnavailableError) return NextResponse.json({ error: e.message }, { status: 503 });
    throw e;
  }
  if (!book) return NextResponse.json({ error: "Livre introuvable" }, { status: 404 });
  const userId = session?.user?.id;
  return NextResponse.json({
    ...book,
    library: userId ? await getStateForMerged(userId, book) : null,
    lists: userId ? await customLists(userId) : [],
  });
}
