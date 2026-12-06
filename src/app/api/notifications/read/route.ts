import { z } from "zod";
import { social, SocialError } from "@/lib/social/http";
import { markRead } from "@/lib/social/notifications";

const body = z.union([
  z.object({ all: z.literal(true) }),
  z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(100) }),
  z.object({ bookId: z.string().min(1).max(64), chapter: z.number().int().min(1).max(10_000) }),
]);

/** POST /api/notifications/read `{ all: true }` | `{ ids }` | `{ bookId, chapter }`: toujours borné au destinataire. */
export const POST = (req: Request) =>
  social(req, async (id) => {
    const parsed = body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new SocialError("Requête invalide", 400);
    return { marked: await markRead(id, parsed.data) };
  });
