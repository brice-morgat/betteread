import { z } from "zod";
import { db } from "@/lib/db";
import { isValidHandle, normalizeHandle } from "@/lib/social/access";
import { ownProfile } from "@/lib/social/profiles";
import { social, SocialError } from "@/lib/social/http";
const profile = z.object({
  handle: z.string().transform(normalizeHandle).refine(isValidHandle).optional(),
  name: z.string().trim().max(60).optional(), bio: z.string().trim().max(200).nullable().optional(),
  activityVisibility: z.enum(["private","friends"]).optional(),
}).strict();
export const GET = (req: Request) => social(req, ownProfile);
export const PUT = (req: Request) => social(req, async id => {
  const input = profile.safeParse(await req.json().catch(() => null));
  if (!input.success) throw new SocialError("Vérifiez votre pseudo (3 à 24 lettres minuscules, chiffres ou _), votre nom et votre description.", 400);
  await db.user.update({ where: { id }, data: input.data });
  return ownProfile(id);
});
