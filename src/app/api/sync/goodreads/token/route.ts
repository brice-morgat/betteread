import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { issueSyncToken, revokeSyncToken } from "@/lib/syncToken";

/** Génère un nouveau jeton de synchro (affiché une seule fois). Remplace le précédent. */
export async function POST() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  return NextResponse.json({ token: await issueSyncToken(session.user.id) });
}

export async function DELETE() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  await revokeSyncToken(session.user.id);
  return NextResponse.json({ ok: true });
}
