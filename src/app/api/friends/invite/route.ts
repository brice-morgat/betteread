import { db } from "@/lib/db";
import { activeInvites, createInvite } from "@/lib/social/profiles";
import { social, limit } from "@/lib/social/http";
export const GET = (req: Request) => social(req,id => db.friendInvite.findMany({ where: activeInvites(id),
  select: { id: true, expiresAt: true }, orderBy: { expiresAt: "asc" }, take: 5 }));
export const POST = (req: Request) => social(req, async id => {
  limit("invite:"+id,10);
  const { token,expiresAt } = await createInvite(id);
  return { path: "/invite/"+token, expiresAt };
});
