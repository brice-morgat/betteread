import { db } from "@/lib/db";
import { social, SocialError, limit } from "@/lib/social/http";
const max = 120 * 1024;
export const POST = (req: Request) => social(req,async id => {
  limit("avatar:"+id,5);
  if (req.headers.get("content-type") !== "image/jpeg" || !req.body)
    throw new SocialError("Une image JPEG est requise.",415);
  if (Number(req.headers.get("content-length")) > max) throw new SocialError("Photo trop volumineuse.",413);
  const reader = req.body.getReader();
  const data = new Uint8Array(max);
  let size = 0;
  try {
    while (true) {
      const { done,value } = await reader.read();
      if (done) break;
      if (size + value.length > max) { await reader.cancel(); throw new SocialError("Photo trop volumineuse.",413); }
      data.set(value,size); size += value.length;
    }
  } finally { reader.releaseLock(); }
  if (size < 4 || data[0] !== 255 || data[1] !== 216 || data[2] !== 255) throw new SocialError("Photo JPEG invalide.",400);
  const bytes = data.slice(0,size);
  await db.avatar.upsert({ where:{userId:id}, create:{userId:id,data:bytes}, update:{data:bytes} });
  return {ok:true};
});
export const DELETE = (req: Request) => social(req,async userId => {
  await db.avatar.deleteMany({ where:{userId} }); return {ok:true};
});
