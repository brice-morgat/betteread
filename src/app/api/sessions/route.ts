import { auth } from "@/auth";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { isOtherUser } from "@/lib/requestUser";
import { sessionInput } from "@/lib/sessionInput";
import { createSession, SessionError } from "@/lib/sessions";

export async function POST(request: Request) {
  const account = await auth();
  const id = account?.user?.id;
  if (!id || isOtherUser(request, id)) return Response.json({ error: "Compte déconnecté." }, { status: 401 });
  const result = sessionInput.safeParse(await request.json().catch(() => null));
  if (!result.success) return Response.json({ error: "Vérifiez la durée (1 à 240 min) et la date." }, { status: 400 });
  try {
    const session = await createSession(id, result.data);
    return Response.json({ durationSec: session.durationSec });
  } catch (error) {
    if (error instanceof SessionError) return Response.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

export async function DELETE(request: Request) {
  const account = await auth();
  const userId = account?.user?.id;
  if (!userId || isOtherUser(request, userId)) {
    return Response.json({ error: "Compte déconnecté." }, { status: 401 });
  }
  const input = await request.json().catch(() => null);
  const sessionId = input?.id;
  if (typeof sessionId !== "string" || !sessionId.trim() || sessionId.length > 200) {
    return Response.json({ error: "Séance invalide." }, { status: 400 });
  }
  const { count } = await db.readingSession.deleteMany({ where: { id: sessionId, userId } });
  if (count === 0) return Response.json({ error: "Séance introuvable." }, { status: 404 });
  revalidatePath("/stats");
  revalidatePath("/ranking");
  return new Response(null, { status: 204 });
}
