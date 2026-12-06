import Link from "next/link";
import { db } from "@/lib/db";

export async function OriginalEditionLink({ isbn13 }: { isbn13?: string }) {
  if (!isbn13) return null;
  const link = await db.editionLink.findFirst({
    where: { frIsbn13: isbn13, status: "found", sourceRef: { not: null } },
    select: { sourceRef: true }, orderBy: { checkedAt: "desc" },
  });
  if (!link?.sourceRef || link.sourceRef === `isbn_${isbn13}`) return null;
  return <Link href={`/book/${encodeURIComponent(link.sourceRef)}`} className="inline-flex min-h-11 items-center text-sm text-accent underline">
    Voir l’édition originale
  </Link>;
}
