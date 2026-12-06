import { RateLimiter } from "@/lib/rateLimit";
import { social, SocialError } from "@/lib/social/http";
import { notificationPulse } from "@/lib/social/notifications";
import { pulseEtag } from "@/lib/social/pulse";

const minute = new RateLimiter(60_000);

/** Sondage léger: `{ unread, latest }`, 304 sans corps si l'ETag n'a pas changé. 60 requêtes/min par utilisateur. */
export const GET = (req: Request) =>
  social(req, async (id) => {
    if (minute.isBlocked(id, 60)) throw new SocialError("Trop de requêtes.", 429);
    minute.add(id);
    const pulse = await notificationPulse(id);
    const etag = pulseEtag(pulse);
    const headers = { ETag: etag, "Cache-Control": "private, no-cache" };
    if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
    return Response.json(pulse, { headers });
  });
