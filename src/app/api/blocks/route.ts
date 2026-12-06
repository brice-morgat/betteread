import { db } from "@/lib/db";
import { removeFriend } from "@/lib/social/profiles";
import { social, missing } from "@/lib/social/http";
export const POST = (req: Request) => social(req, async id => {
  const other = (await req.json().catch(() => null))?.userId;
  if (typeof other !== "string") throw missing();
  return removeFriend(id, other,true);
});
export const GET = (req: Request) => social(req,id => db.block.findMany({ where: {blockerId:id}, select: { blockedId:true,
  blocked:{select:{handle:true}} }, take:20, orderBy: {id:"asc"} }));
