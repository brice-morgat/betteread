import { social } from "@/lib/social/http";
import { listNotifications } from "@/lib/social/notifications";

/** GET /api/notifications?cursor= -> { items, nextCursor } (20 par page, filtrées selon les droits du moment). */
export const GET = (req: Request) => social(req, (id) => listNotifications(id, new URL(req.url).searchParams.get("cursor")));
