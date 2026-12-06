/** Tri et aperçu des livres d'une liste: fonctions pures (utilisables côté client et testables sans base). */
import { norm } from "./providers/match";

export const SORTS = ["added", "title", "author"] as const;
export type ListSort = (typeof SORTS)[number];

export const SORT_LABEL: Record<ListSort, string> = {
  added: "Ajout récent",
  title: "Titre",
  author: "Auteur",
};

export const isListSort = (s: unknown): s is ListSort => typeof s === "string" && (SORTS as readonly string[]).includes(s);

export interface SortableItem {
  addedAt: Date;
  title: string;
  authors: string[];
}

/** Titre normalisé sans article initial: « L'Étranger » se classe à « E ». */
export function titleKey(title: string): string {
  return norm(title).replace(/^(?:le|la|les|l|the|a) (?=\S)/, "");
}

/** Nom de famille normalisé du premier auteur (dernier mot du nom). */
export function authorKey(authors: string[]): string {
  const words = norm(authors[0] ?? "").split(" ").filter(Boolean);
  return words[words.length - 1] ?? "";
}

/** Tri stable; ne modifie pas le tableau reçu. */
export function sortItems<T extends SortableItem>(items: T[], sort: ListSort): T[] {
  const indexed = items.map((item, i) => ({ item, i }));
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  indexed.sort((x, y) => {
    let r = 0;
    if (sort === "title") r = cmp(titleKey(x.item.title), titleKey(y.item.title));
    else if (sort === "author") {
      r = cmp(authorKey(x.item.authors), authorKey(y.item.authors)) || cmp(titleKey(x.item.title), titleKey(y.item.title));
    } else r = y.item.addedAt.getTime() - x.item.addedAt.getTime();
    return r || x.i - y.i;
  });
  return indexed.map((x) => x.item);
}

/** Les n premières couvertures disponibles d'une liste, complétées par des `null` (tuiles neutres). */
export function mosaicCovers(items: { coverUrl?: string | null }[], n = 4): (string | null)[] {
  const urls = items.map((i) => i.coverUrl).filter((u): u is string => !!u).slice(0, n);
  return [...urls, ...Array.from({ length: n - urls.length }, () => null)];
}

/** Durée pendant laquelle un retrait de la liste peut être annulé. */
export const UNDO_WINDOW_MS = 6000;

/** « 0 livre »,« 1 livre », « 5 livres ». */
export const bookCount = (n: number) => `${n} livre${n > 1 ? "s" : ""}`;
