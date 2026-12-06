import { detectTropes, getTrope, type TropeLang } from "../tropes";
import { googleSearchGuarded, resolveBook } from "./aggregate";
import { uniqueBooks, type ChartItem } from "./charts";
import { cachedList, resolveList } from "./lastKnown";
import { booksWithTrope } from "./openlibrary";
import { convertEditions, isFrenchIsbn } from "./translate";
import type { ProviderBook } from "./types";

const WEEK = 7 * 86400_000;

export function confirmedBooks(volumes: ProviderBook[], slug: string): ChartItem[] {
  return volumes.filter((b) => b.language === "fr" && b.coverUrl && isFrenchIsbn(b.isbn13) &&
    (b.description?.length ?? 0) >= 200 &&
    detectTropes({ title: b.title, description: b.description }).some((t) => t.slug === slug && t.source === "text"))
    .sort((a, b) => (b.publishedYear ?? 0) - (a.publishedYear ?? 0))
    .map((b) => ({ id: `isbn_${b.isbn13}`, title: b.title, authors: b.authors, coverUrl: b.coverUrl }));
}

export async function tropeRow(slug: string, lang: TropeLang): Promise<ChartItem[]> {
  const trope = getTrope(slug);
  if (!trope) return [];
  return cachedList<ChartItem>(`trope-${slug}-${lang}`, async (publish) => {
    let degraded = false;
    const groups: ChartItem[][] = [[], [], []];
    const ready = () => uniqueBooks(groups.flat()).slice(0, 20);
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
