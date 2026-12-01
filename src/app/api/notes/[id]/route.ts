import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { deleteNote, listNotes, updateNote } from "@/lib/notes";
import { notePatch } from "@/lib/schemas";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const parsed = notePatch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  const bookId = await updateNote(session.user.id, (await params).id, parsed.data);
  if (!bookId) return NextResponse.json({ error: "Note introuvable" }, { status: 404 });
  return NextResponse.json({ notes: await listNotes(session.user.id, bookId) });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const bookId = await deleteNote(session.user.id, (await params).id);
  if (!bookId) return NextResponse.json({ error: "Note introuvable" }, { status: 404 });
  return NextResponse.json({ notes: await listNotes(session.user.id, bookId) });
}
