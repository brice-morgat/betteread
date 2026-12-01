import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { enrichWithStored } from "@/lib/enrich";
import { getBookById } from "@/lib/providers/aggregate";
import { customLists, getStateForMerged } from "@/lib/library";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^(isbn|ol|gb)_[A-Za-z0-9_-]+$/.test(id)) {
    return NextResponse.json({ error: "Identifiant invalide" }, { status: 400 });
  }
  const session = await auth();
  const found = await getBookById(id);
  if (!found) return NextResponse.json({ error: "Livre introuvable" }, { status: 404 });
  const book = await enrichWithStored(found);
  const userId = session?.user?.id;
  return NextResponse.json({
    ...book,
    library: userId ? await getStateForMerged(userId, book) : null,
    lists: userId ? await customLists(userId) : [],
  });
}
