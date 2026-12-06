import { revalidatePath } from "next/cache";
import { respondChallenge } from "@/lib/game/gameDb";
import { badRequest, gameError, requestUser, respondBody, unauthorized } from "@/lib/game/http";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const userId = await requestUser(req);
  if (!userId) return unauthorized();
  const body = respondBody.safeParse(await req.json().catch(() => null));
  if (!body.success) return badRequest();
  try {
    const member = await respondChallenge(userId, (await ctx.params).id, body.data.action);
    revalidatePath("/stats");
    return Response.json({ status: member.status });
  } catch (error) {
    return gameError(error);
  }
}
