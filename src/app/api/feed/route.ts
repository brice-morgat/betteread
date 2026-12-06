import { social } from "@/lib/social/http";
import { listFeed } from "@/lib/social/activity";

/** GET /api/feed?cursor= -> { items, nextCursor } (20 par page, amis seulement). */
export const GET = (req: Request) => social(req, (id) => listFeed(id, new URL(req.url).searchParams.get("cursor")));
