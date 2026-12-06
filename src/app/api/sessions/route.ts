import { auth } from "@/auth";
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
