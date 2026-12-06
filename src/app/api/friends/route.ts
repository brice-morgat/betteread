import { friendsPage } from "@/lib/social/profiles";
import { social } from "@/lib/social/http";
export const GET = (req: Request) => social(req, id => friendsPage(id,new URL(req.url).searchParams.get("cursor")));
