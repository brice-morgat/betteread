import { getGameSummary } from "@/lib/game/gameDb";
import { requestUser, unauthorized } from "@/lib/game/http";

/** Gamification masquée: seul `enabled: false` est renvoyé (l'XP continue d'être comptée en silence). */
export async function GET(req: Request) {
  const userId = await requestUser(req);
  if (!userId) return unauthorized();
  const summary = await getGameSummary(userId);
  return Response.json(summary.enabled ? summary : { enabled: false }, { headers: { "Cache-Control": "private, no-store" } });
}
