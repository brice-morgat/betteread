/**
 * Rangées de l'accueil: définition par langue, et rangées françaises obtenues en convertissant
 * les listes anglaises (Goodreads, tendances, sujets Open Library) vers l'édition française.
 */
import { popularThisMonth, uniqueBooks, type ChartItem } from "./providers/charts";
import { cachedList } from "./providers/lastKnown";
import { bySubject, trending } from "./providers/openlibrary";
import { convertEditions, type FrenchEdition } from "./providers/translate";

export const OL_ROWS: { title: string; subject: string }[] = [
  { title: "Science-fiction", subject: "science_fiction" },
  { title: "Fantasy", subject: "fantasy" },
  { title: "Policier & thriller", subject: "mystery_and_detective_stories" },
  { title: "Romance", subject: "romance" },
  { title: "Histoire", subject: "history" },
];

const DAY = 86400_000;
/** Recherches réseau (titres absents du cache) lancées par construction de rangée; la suite reprend 10 minutes plus tard. */
export const MAX_LOOKUPS_PER_BUILD = 24;
/** En dessous, la rangée est annoncée comme incomplète; en dessous du minimum, elle disparaît. */
export const COMFORTABLE_ROW = 8;
export const MIN_CONVERTED_ROW = 5;

/** Rangées dont la dernière construction est restée incomplète (réseau, quota, budget). */
const incomplete = new Set<string>();
export const isRowIncomplete = (key: string) => incomplete.has(key);

type Converter = typeof convertEditions;

function toItem(e: FrenchEdition, source: ChartItem): ChartItem {
  // Un livre déjà français garde sa fiche d'origine.
  if (e.method === "already-french") return source;
  return { id: e.id, originalId: source.id, title: e.title, authors: e.authors, coverUrl: e.coverUrl };
}

/**
 * Convertit une rangée anglaise en rangée française. Les livres sans édition française sont écartés.
 * Publie au fur et à mesure; un échec ne fait jamais d'erreur visible (dernière liste connue conservée).
 */
export function frenchRow(
  key: string,
  source: () => Promise<ChartItem[]>,
  convert: Converter = convertEditions,
): Promise<ChartItem[]> {
  return cachedList<ChartItem>(
    `fr-${key}`,
    async (publish) => {
      const items = await source();
      const found: (ChartItem | null)[] = items.map(() => null);
      const ready = () => uniqueBooks(found.filter((x): x is ChartItem => !!x));
      try {
        const queries = items.map((i) => ({ title: i.title, authors: i.authors, id: i.id }));
        const { failed, capped } = await convert(
          queries,
          (i, e) => {
            if (e) found[i] = toItem(e, items[i]);
            publish(ready());
          },
          MAX_LOOKUPS_PER_BUILD,
        );
        const degraded = failed > 0 || capped;
        if (degraded) incomplete.add(key);
        else incomplete.delete(key);
        return { items: ready(), degraded };
      } catch {
        incomplete.add(key);
        return { items: ready(), degraded: true };
      }
    },
    { ttl: DAY },
  );
}

export const popularThisMonthFr = () => frenchRow("goodreads-month", () => popularThisMonth());
export const trendingFr = () => frenchRow("trending", () => trending(20));
export const bySubjectFr = (subject: string) => frenchRow(`subject-${subject}`, () => bySubject(subject, 20));

export interface RowDef {
  key: string;
  title: string;
  load: () => Promise<ChartItem[]>;
  /** Nombre minimal d'éléments pour afficher la rangée. */
  min: number;
  /** Rangée convertie: affiche la mention « en cours de recherche » quand elle est incomplète. */
  converted?: boolean;
}

/**
 * Rangées converties du mode français, après les classements français (Apple, nouveautés) et avant
 * la sélection manuelle. En mode « toutes les langues », rien n'est converti.
 */
export function convertedRows(lang: "fr" | "all"): RowDef[] {
  if (lang !== "fr") return [];
  return [
    { key: "goodreads-month", title: "Sorties populaires du mois (Goodreads), en français", load: popularThisMonthFr, min: MIN_CONVERTED_ROW, converted: true },
    { key: "trending", title: "Tendances du moment, en français", load: trendingFr, min: MIN_CONVERTED_ROW, converted: true },
    ...OL_ROWS.map((r) => ({
      key: `subject-${r.subject}`,
      title: r.title,
      load: () => bySubjectFr(r.subject),
      min: MIN_CONVERTED_ROW,
      converted: true,
    })),
  ];
}
