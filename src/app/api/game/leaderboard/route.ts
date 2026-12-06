import { getLeaderboard } from "@/lib/game/gameDb";
import { badRequest, boardQuery, gameError, requestUser, unauthorized } from "@/lib/game/http";
import { localDayKey } from "@/lib/game/periods";

export async function GET(req: Request) {
  const userId = await requestUser(req);
  if (!userId) return unauthorized();
  const q = boardQuery.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!q.success) return badRequest();
  try {
    const board = await getLeaderboard(userId, q.data.criterion, q.data.kind, q.data.anchor ?? localDayKey(new Date()));
    return Response.json(board, { headers: { "Cache-Control": "private, max-age=15" } });
  } catch (error) {
    return gameError(error);
  }
}
