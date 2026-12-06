import { revalidatePath } from "next/cache";
import { setGameSettings } from "@/lib/game/gameDb";
import { badRequest, gameError, requestUser, settingsBody, unauthorized } from "@/lib/game/http";

export async function PUT(req: Request) {
  const userId = await requestUser(req);
  if (!userId) return unauthorized();
  const body = settingsBody.safeParse(await req.json().catch(() => null));
  if (!body.success) return badRequest();
  try {
    const p = await setGameSettings(userId, body.data);
    for (const path of ["/stats", "/ranking", "/settings"]) revalidatePath(path);
    return Response.json({ enabled: p.enabled, rankOptIn: p.rankOptIn, dailyGoalMin: p.dailyGoalMin });
  } catch (error) {
    return gameError(error);
  }
}
