import { detectTropes, getTrope, type TropeLang } from "../tropes";
import { googleSearchGuarded, resolveBook } from "./aggregate";
import { uniqueBooks, type ChartItem } from "./charts";
import { cachedList, resolveList } from "./lastKnown";
import { booksWithTrope } from "./openlibrary";
import { convertEditions, isFrenchIsbn } from "./translate";
import type { ProviderBook } from "./types";

const WEEK = 7 * 86400_000;
/** Livres par page de résultats d'un thème. */
export const TROPE_PAGE_SIZE = 40;

export function confirmedBooks(volumes: ProviderBook[], slug: string): ChartItem[] {
  return volumes.filter((b) => b.language === "fr" && b.coverUrl && isFrenchIsbn(b.isbn13) &&
    (b.description?.length ?? 0) >= 200 &&
    detectTropes({ title: b.title, description: b.description }).some((t) => t.slug === slug && t.source === "text"))
    .sort((a, b) => (b.publishedYear ?? 0) - (a.publishedYear ?? 0))
    .map((b) => ({ id: `isbn_${b.isbn13}`, title: b.title, authors: b.authors, coverUrl: b.coverUrl }));
}

/** Pages suivantes: les volumes confirmés d'abord, puis les autres volumes français complets renvoyés par la requête du thème. */
export function pageBooks(volumes: ProviderBook[], slug: string): ChartItem[] {
  const confirmed = confirmedBooks(volumes, slug);
  const seen = new Set(confirmed.map((b) => b.id));
  const likely = volumes.filter((b) => b.language === "fr" && b.coverUrl && isFrenchIsbn(b.isbn13) &&
    (b.description?.length ?? 0) >= 100 && !seen.has(`isbn_${b.isbn13}`))
    .map((b) => ({ id: `isbn_${b.isbn13}`, title: b.title, authors: b.authors, coverUrl: b.coverUrl }));
  return uniqueBooks([...confirmed, ...likely]);
}

export async function tropeRow(slug: string, lang: TropeLang): Promise<ChartItem[]> {
  const trope = getTrope(slug);
  if (!trope) return [];
  return cachedList<ChartItem>(`trope-${slug}-${lang}`, async (publish) => {
    let degraded = false;
    const groups: ChartItem[][] = [[], [], []];
    const ready = () => uniqueBooks(groups.flat()).slice(0, TROPE_PAGE_SIZE);
    async function addSource(index: number, items: ChartItem[]) {
      if (lang === "all" || !items.length) groups[index] = items;
      else {
        const editions: (ChartItem | undefined)[] = [];
        const result = await convertEditions(items, (i, edition) => {
          if (!edition) return;
          editions[i] = edition.method === "already-french" ? items[i] : { ...edition, originalId: items[i].id };
          groups[index] = editions.filter((b): b is ChartItem => !!b);
          publish(ready());
        });
        if (result.failed || result.capped) degraded = true;
      }
      publish(ready());
    }
    const queries = trope.queriesFr.map((query) => ({ query, offset: 0 }));
    if (queries.length) queries.push({ query: queries[0].query, offset: 20 });
    const sources = await Promise.allSettled([
      (async () => {
        const seeds = await resolveList(trope.seeds ?? [], ([title, author]) => resolveBook(title, [author]));
        if (seeds.degraded) degraded = true;
        await addSource(0, seeds.items);
      })(),
      (async () => {
        if (trope.olSubject) await addSource(1, await booksWithTrope(trope.olSubject, lang === "fr"));
      })(),
      (async () => {
        const pages = await Promise.allSettled(queries.map(({ query, offset }) =>
          googleSearchGuarded(query, 20, { lang: "fr", offset, revalidate: WEEK / 1000 })));
        if (pages.some((p) => p.status === "rejected")) degraded = true;
        groups[2] = confirmedBooks(pages.flatMap((p) => p.status === "fulfilled" ? p.value : []), slug);
        publish(ready());
      })(),
    ]);
    return { items: ready(), degraded: degraded || sources.some((s) => s.status === "rejected") };
  }, { ttl: WEEK });
}

/**
 * Une page de résultats d'un thème. La page 1 est la rangée habituelle; les suivantes vont plus loin dans
 * Open Library et dans les requêtes Google du thème (sans les livres déjà montrés en page 1).
 */
export async function tropePage(slug: string, lang: TropeLang, page: number): Promise<ChartItem[]> {
  if (page <= 1) return tropeRow(slug, lang);
  const trope = getTrope(slug);
  if (!trope) return [];
  return cachedList<ChartItem>(`trope-${slug}-${lang}-p${page}`, async (publish) => {
    const first = new Set((await tropeRow(slug, lang)).map((b) => b.id));
    const fresh = (items: ChartItem[]) => uniqueBooks(items).filter((b) => !first.has(b.id)).slice(0, TROPE_PAGE_SIZE);
    let degraded = false;
    const found: ChartItem[] = [];
    const offset = 40 + (page - 2) * 40;
    const [google, ol] = await Promise.allSettled([
      Promise.allSettled(trope.queriesFr.flatMap((query) => [0, 20].map((extra) =>
        googleSearchGuarded(query, 20, { lang: "fr", offset: offset + extra, revalidate: WEEK / 1000 })))),
      trope.olSubject && lang === "all" ? booksWithTrope(trope.olSubject, false, page) : Promise.resolve([]),
    ]);
    if (google.status === "fulfilled") {
      if (google.value.some((p) => p.status === "rejected")) degraded = true;
      found.push(...pageBooks(google.value.flatMap((p) => p.status === "fulfilled" ? p.value : []), slug));
    } else degraded = true;
    publish(fresh(found));
    if (ol.status === "fulfilled") found.push(...ol.value);
    else degraded = true;
    return { items: fresh(found), degraded };
  }, { ttl: WEEK });
}
