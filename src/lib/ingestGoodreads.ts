import { db } from "./db";
import { checkShelfOwner } from "./goodreadsAccount";
import { importGoodreadsRows, type ImportSummary } from "./importGoodreads";
import { bookPageToRow, parseBookPage, parseShelfPage } from "./goodreadsParsers";

const STATUS_LABEL = { read: "lu", reading: "en cours", "to-read": "à lire" } as const;
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/**
 * Livre vu pour la première fois et classé autrement ici: écriture activée = synchro à double sens, Goodreads l'emporte
 * (sauf changement local en attente). Ensuite, la fusion à trois voies décide, avec ou sans écriture.
 */
async function goodreadsWins(userId: string): Promise<boolean> {
  const link = await db.syncLink.findUnique({ where: { userId_provider: { userId, provider: "goodreads" } } });
  return !!link?.writeEnabled;
}

/** Refuse toute étagère tant que le compte n'est pas confirmé, puis celles des autres comptes. */
async function assertOwnShelf(userId: string, url: string, own: boolean) {
  const link = await db.syncLink.findUnique({ where: { userId_provider: { userId, provider: "goodreads" } } });
  const account = { id: link?.goodreadsUserId ?? null, confirmed: !!link?.goodreadsUserConfirmed };
  const check = checkShelfOwner(account, url, own);
  if (check.ok) return;
  // Compte repéré: proposé dans les Réglages, mais rien n'est importé avant confirmation.
  if (check.suggest) {
    await db.syncLink.updateMany({ where: { userId, provider: "goodreads" }, data: { goodreadsUserId: check.suggest } });
  }
  throw new Error(check.error);
}

/** Fiche livre reçue du navigateur: stocke la note de l'œuvre et ajoute ce qui manque ici (jamais de remplacement). */
export async function ingestBookPage(userId: string, html: string): Promise<{ message: string; summary: ImportSummary }> {
  const page = parseBookPage(html);
  const summary = await importGoodreadsRows(userId, [bookPageToRow(page)], { bookPage: true });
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
  stats: {
    rows: number;
    totalBooks: number | null;
    created: number;
    statusSet: number;
    statusUpdated: number;
    detailsUpdated: number;
    listsRemoved: number;
  };
}

/** Étagère reçue du navigateur: importe tous les livres de la page (idempotent). */
export async function ingestShelfPage(userId: string, html: string, url: string, own = false): Promise<ShelfIngest> {
  await assertOwnShelf(userId, url, own);
  const { rows, totalBooks } = parseShelfPage(html);
  const stats = { rows: rows.length, totalBooks: totalBooks ?? null, created: 0, statusSet: 0, statusUpdated: 0, detailsUpdated: 0, listsRemoved: 0 };
  if (rows.length === 0) return { message: "Aucun livre sur cette page.", stats };
  const s = await importGoodreadsRows(userId, rows, { live: true, goodreadsWins: await goodreadsWins(userId) });
  stats.created = s.booksCreated;
  stats.statusSet = s.statusSet;
  stats.statusUpdated = s.statusUpdated;
  stats.detailsUpdated = s.detailsUpdated;
  stats.listsRemoved = s.listsRemoved;

  const parts = [
    plural(rows.length, "livre reçu", "livres reçus") +
      (totalBooks && totalBooks > rows.length ? ` sur ${totalBooks}` : ""),
    `${s.booksCreated} ajouté${s.booksCreated > 1 ? "s" : ""}, ${s.booksMatched} déjà connu${s.booksMatched > 1 ? "s" : ""}`,
  ];
  if (s.statusSet) parts.push(plural(s.statusSet, "statut appliqué", "statuts appliqués"));
  if (s.statusUpdated) parts.push(plural(s.statusUpdated, "statut mis à jour depuis Goodreads", "statuts mis à jour depuis Goodreads"));
  if (s.statusKept) parts.push(`${s.statusKept} déjà classé${s.statusKept > 1 ? "s" : ""} ici autrement (conservés)`);
  if (s.detailsUpdated) parts.push(plural(s.detailsUpdated, "note ou date mise à jour", "notes ou dates mises à jour"));
  if (s.listsRemoved) parts.push(plural(s.listsRemoved, "retrait de liste", "retraits de listes"));
  if (s.conflicts) parts.push(`${plural(s.conflicts, "conflit", "conflits")} (voir Réglages)`);
  if (totalBooks && totalBooks > rows.length) {
    parts.push("ouvrez la page suivante de l'étagère puis relancez le favori");
  }
  if (s.errors.length) parts.push(`${s.errors.length} en erreur`);
  return { message: parts.join(" · "), stats };
}
