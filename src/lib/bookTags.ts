/** Étiquettes personnelles (tropes du catalogue) posées par l'utilisateur sur son exemplaire. */
import { z } from "zod";
import { db, type DbClient } from "./db";
import { isTropeSlug } from "./tropes";

export const MAX_TAGS_PER_BOOK = 20;

export const tagInput = z.object({
  action: z.enum(["add", "remove"]),
  ref: z.string().min(3).max(120),
  slug: z.string().min(1).max(60),
});
export type TagInput = z.infer<typeof tagInput>;

/** Slugs des étiquettes de l'utilisateur sur ce livre, dans l'ordre d'ajout. */
export async function listTags(userId: string, bookId: string, client: DbClient = db): Promise<string[]> {
  const rows = await client.bookTag.findMany({
    where: { userId, bookId },
    orderBy: [{ createdAt: "asc" }, { slug: "asc" }],
    select: { slug: true },
  });
  return rows.map((r) => r.slug).filter(isTropeSlug);
}

/** Idempotent. Refuse un slug hors catalogue et au-delà de `MAX_TAGS_PER_BOOK`. */
export async function addTag(userId: string, bookId: string, slug: string, client: DbClient = db): Promise<void> {
  if (!isTropeSlug(slug)) throw new Error("Trope inconnu.");
  const count = await client.bookTag.count({ where: { userId, bookId } });
  const has = await client.bookTag.findUnique({ where: { userId_bookId_slug: { userId, bookId, slug } } });
  if (has) return;
  if (count >= MAX_TAGS_PER_BOOK) throw new Error(`Vingt étiquettes au plus par livre.`);
  await client.bookTag.create({ data: { userId, bookId, slug } });
}

/** Idempotent; ne touche que les étiquettes de cet utilisateur. */
export async function removeTag(userId: string, bookId: string, slug: string, client: DbClient = db): Promise<void> {
  await client.bookTag.deleteMany({ where: { userId, bookId, slug } });
}
