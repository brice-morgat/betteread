import { auth } from "@/auth";
import { isOtherUser } from "../requestUser";
import { RateLimiter } from "../rateLimit";
import { Prisma } from "@prisma/client";

export class SocialError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
export const missing = () => new SocialError("Introuvable", 404);
const hour = new RateLimiter(3_600_000);
const day = new RateLimiter(86_400_000);
export function limit(key: string, max: number, daily = false) {
  const limiter = daily ? day : hour;
  if (limiter.isBlocked(key, max)) throw new SocialError("Trop de tentatives. Réessayez plus tard.", 429);
  limiter.add(key);
}
export function socialJson(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}
export async function social(req: Request, action: (id: string) => Promise<unknown>) {
  const id = (await auth())?.user?.id;
  if (!id || isOtherUser(req, id)) return socialJson({ error: "Reconnectez-vous." }, 401);
  try {
    const result = await action(id);
    return result instanceof Response ? result : socialJson(result);
  } catch (error) {
    if (error instanceof SocialError) return socialJson({ error: error.message }, error.status);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
      return socialJson({ error: "Cette valeur est déjà utilisée." }, 409);
    throw error;
  }
}
