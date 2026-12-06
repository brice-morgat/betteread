import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { autoSync, serverSync } from "@/lib/goodreadsServerSync";
import { isOtherUser } from "@/lib/requestUser";

/** Bouton «Synchroniser», ou `?auto=1` à l'ouverture de l'application (espacée par le serveur). */
export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (isOtherUser(req, session.user.id)) return NextResponse.json({ error: "Autre compte connecté" }, { status: 401 });
  const auto = new URL(req.url).searchParams.get("auto") === "1";
  return NextResponse.json(await (auto ? autoSync(session.user.id) : serverSync(session.user.id)));
}
