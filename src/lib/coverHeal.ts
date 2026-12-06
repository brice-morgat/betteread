import { db } from "./db";
import { getBookById, resolveBook } from "./providers/aggregate";

interface CoverBook {
  id: string;
  title: string;
  authors: string;
  isbn13: string | null;
  coverUrl: string | null;
}

/** Adresse Open Library devinée à l'import à partir de l'ISBN: elle répond 404 si l'image n'existe pas. */
export const isGuessedCover = (url: string | null) => !!url && url.includes("covers.openlibrary.org/b/isbn/");

async function imageLoads(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(4000) });
    return res.ok;
  } catch {
    return false;
  }
}

function authorsOf(json: string): string[] {
  try {
    const list: unknown = JSON.parse(json);
    return Array.isArray(list) ? list.filter((a): a is string => typeof a === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Livres importés de Goodreads: la couverture est absente ou devinée (Open Library par ISBN, souvent 404),
 * alors que la fiche, elle, interroge les fournisseurs. On va chercher une vraie couverture et on la mémorise,
 * pour que « Mes listes » l'affiche comme la fiche. Ne lève jamais; renvoie les couvertures corrigées par id.
 */
export async function healCovers(books: CoverBook[], limit = 12): Promise<Map<string, string>> {
  const healed = new Map<string, string>();
  const todo: CoverBook[] = [];
  for (const b of books) {
    if (todo.length >= limit) break;
    if (!b.coverUrl || (isGuessedCover(b.coverUrl) && !(await imageLoads(b.coverUrl)))) todo.push(b);
  }
  await Promise.all(
    todo.map(async (b) => {
      try {
        let found = b.isbn13 ? await getBookById(`isbn_${b.isbn13}`).catch(() => null) : null;
        if (!found?.coverUrl) found = await resolveBook(b.title, authorsOf(b.authors));
        if (!found?.coverUrl || found.coverUrl === b.coverUrl) return;
        await db.book.update({ where: { id: b.id }, data: { coverUrl: found.coverUrl } });
        healed.set(b.id, found.coverUrl);
      } catch {
        // Fournisseur en panne: on réessaiera au prochain affichage.
      }
    }),
  );
  return healed;
}
