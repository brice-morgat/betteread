import { revalidatePath } from "next/cache";
import { createChallenge, createSuggested, listChallenges } from "@/lib/game/gameDb";
import { badRequest, challengeBody, gameError, requestUser, unauthorized } from "@/lib/game/http";

export async function GET(req: Request) {
  const userId = await requestUser(req);
  if (!userId) return unauthorized();
  return Response.json({ challenges: await listChallenges(userId) });
}

export async function POST(req: Request) {
  const userId = await requestUser(req);
  if (!userId) return unauthorized();
  const body = challengeBody.safeParse(await req.json().catch(() => null));
  if (!body.success) return badRequest("Vérifiez le type, la cible et les dates du défi.");
  try {
    const created = "suggestion" in body.data ? await createSuggested(userId, body.data.suggestion) : await createChallenge(userId, body.data);
    revalidatePath("/stats");
    return Response.json({ id: created.id, title: created.title }, { status: 201 });
  } catch (error) {
    return gameError(error);
  }
}
