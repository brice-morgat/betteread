import { db } from "./db";
import { findBook } from "./library";
import type { MergedBook } from "./providers/types";

const PREFIX = { openlibrary: "ol", googlebooks: "gb" } as const;

/**
 * Complète une fiche avec ce que Goodreads nous a déjà envoyé (stocké en base):
 * - la note de l'ŒUVRE (toutes éditions): c'est le croisement édition française → note mondiale;
 * - la description Goodreads si aucune autre source n'en a.
 * Le résumé des autres sources (français) garde la priorité.
 */
export async function enrichWithStored(merged: MergedBook): Promise<MergedBook> {
  const refs = [
    merged.id,
    ...Object.values(merged.sources).flatMap((s) =>
      s && s.provider in PREFIX ? [`${PREFIX[s.provider as keyof typeof PREFIX]}_${s.externalId}`] : [],
    ),
  ];
  let book = null;
  for (const r of refs) {
    book = await findBook(r);
    if (book) break;
  }
  if (!book) return merged;

  const gr = await db.externalRef.findFirst({
    where: { bookId: book.id, provider: "goodreads", rating: { not: null } },
  });
  return {
    ...merged,
    description: merged.description ?? book.description ?? undefined,
    ratings: gr?.rating
      ? { ...merged.ratings, goodreads: { rating: gr.rating, count: gr.ratingsCount ?? undefined } }
      : merged.ratings,
  };
}
