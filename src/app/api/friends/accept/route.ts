import { acceptInvite } from "@/lib/social/profiles";
import { social, limit, missing } from "@/lib/social/http";
export const POST = (req: Request) => social(req, async id => {
  limit("accept:"+id,20,true);
  const token = (await req.json().catch(() => null))?.token;
  if (typeof token !== "string" || token.length !== 43) throw missing();
  return acceptInvite(token,id);
});
