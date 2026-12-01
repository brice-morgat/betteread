import { db } from "./db";
import { importGoodreadsRows, type ImportSummary } from "./importGoodreads";
import { bookPageToRow, parseBookPage, parseShelfPage } from "./goodreadsParsers";

const STATUS_LABEL = { read: "lu", reading: "en cours", "to-read": "à lire" } as const;
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Écriture activée = synchro à double sens: Goodreads fait foi pour les statuts (sauf changement local en attente). */
async function goodreadsWins(userId: string): Promise<boolean> {
  const link = await db.syncLink.findUnique({ where: { userId_provider: { userId, provider: "goodreads" } } });
  return !!link?.writeEnabled;
}

/** Retient l'identifiant du compte Goodreads (lu dans l'adresse d'une étagère) pour pouvoir relire toute la bibliothèque. */
export async function rememberGoodreadsUser(userId: string, url: string) {
  const id = new URL(url).pathname.match(/^\/review\/list\/(\d+)/)?.[1];
  if (id) {
    // (Pas de filtre «NOT»: en SQL, il ignorerait justement les lignes où l'identifiant est encore vide.)
    await db.syncLink.updateMany({ where: { userId, provider: "goodreads" }, data: { goodreadsUserId: id } });
  }
}

/** Fiche livre reçue du navigateur: stocke la note de l'œuvre et reprend votre statut/note Goodreads. */
export async function ingestBookPage(userId: string, html: string): Promise<{ message: string; summary: ImportSummary }> {
  const page = parseBookPage(html);
  const summary = await importGoodreadsRows(userId, [bookPageToRow(page)], { goodreadsWins: await goodreadsWins(userId) });
  if (summary.errors.length) throw new Error(summary.errors[0].message);

  const parts: string[] = [page.title];
  const { averageRating, ratingsCount } = page.stats;
  if (averageRating) {
    parts.push(
      `note Goodreads ${averageRating.toLocaleString("fr-FR")}${ratingsCount ? ` (${ratingsCount.toLocaleString("fr-FR")} notes)` : ""}`,
    );
  }
  if (page.viewer.status) {
    parts.push(
      summary.statusKept
        ? `déjà classé ici autrement, statut conservé`
        : `statut ${STATUS_LABEL[page.viewer.status]}${page.viewer.rating ? `, votre note ${page.viewer.rating}` : ""}`,
    );
  }
  return { message: parts.join(" · "), summary };
}

export interface ShelfIngest {
  message: string;
  /** Pour que le script sache combien de pages relire. */
  stats: { rows: number; totalBooks: number | null; created: number; statusSet: number; statusUpdated: number };
}

/** Étagère reçue du navigateur: importe tous les livres de la page (idempotent). */
export async function ingestShelfPage(userId: string, html: string, url: string): Promise<ShelfIngest> {
  await rememberGoodreadsUser(userId, url);
  const { rows, totalBooks } = parseShelfPage(html);
  const stats = { rows: rows.length, totalBooks: totalBooks ?? null, created: 0, statusSet: 0, statusUpdated: 0 };
  if (rows.length === 0) return { message: "Aucun livre sur cette page.", stats };
  const s = await importGoodreadsRows(userId, rows, { goodreadsWins: await goodreadsWins(userId) });
  stats.created = s.booksCreated;
  stats.statusSet = s.statusSet;
  stats.statusUpdated = s.statusUpdated;

  const parts = [
    plural(rows.length, "livre reçu", "livres reçus") +
      (totalBooks && totalBooks > rows.length ? ` sur ${totalBooks}` : ""),
    `${s.booksCreated} ajouté${s.booksCreated > 1 ? "s" : ""}, ${s.booksMatched} déjà connu${s.booksMatched > 1 ? "s" : ""}`,
  ];
  if (s.statusSet) parts.push(plural(s.statusSet, "statut appliqué", "statuts appliqués"));
  if (s.statusUpdated) parts.push(plural(s.statusUpdated, "statut mis à jour depuis Goodreads", "statuts mis à jour depuis Goodreads"));
  if (s.statusKept) parts.push(`${s.statusKept} déjà classé${s.statusKept > 1 ? "s" : ""} ici autrement (conservés)`);
  if (totalBooks && totalBooks > rows.length) {
    parts.push("ouvrez la page suivante de l'étagère puis relancez le favori");
  }
  if (s.errors.length) parts.push(`${s.errors.length} en erreur`);
  return { message: parts.join(" · "), stats };
}
