import { revalidatePath } from "next/cache";
import { archiveChallenge, deleteChallenge, retryChallenge } from "@/lib/game/gameDb";
import { badRequest, challengePatch, gameError, requestUser, unauthorized } from "@/lib/game/http";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, ctx: Ctx) {
  const userId = await requestUser(req);
  if (!userId) return unauthorized();
  const body = challengePatch.safeParse(await req.json().catch(() => null));
  if (!body.success) return badRequest();
  const { id } = await ctx.params;
  try {
    if (body.data.action === "archive") await archiveChallenge(userId, id);
    else {
      const created = await retryChallenge(userId, id);
      revalidatePath("/stats");
      return Response.json({ id: created.id });
    }
    revalidatePath("/stats");
    return new Response(null, { status: 204 });
  } catch (error) {
    return gameError(error);
  }
}

export async function DELETE(req: Request, ctx: Ctx) {
  const userId = await requestUser(req);
  if (!userId) return unauthorized();
  await deleteChallenge(userId, (await ctx.params).id);
  revalidatePath("/stats");
  return new Response(null, { status: 204 });
}
