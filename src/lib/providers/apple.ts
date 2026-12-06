import { getJson } from "./http";
import { isNoise } from "./googlebooks";
import { cachedList } from "./lastKnown";
import { resolveEntries, type ChartEntry, type ChartItem } from "./charts";
import { norm } from "./match";
import { throttled } from "./aggregate";

export const APPLE_GENRES = [
  ["fantasy", "Fantasy en librairie"], ["romance historique", "Romance historique"],
  ["thriller psychologique", "Thrillers psychologiques"], ["polar", "Polars"],
  ["science-fiction", "Science-fiction en librairie"], ["roman jeunesse", "Romans jeunesse"],
  ["romance contemporaine", "Romance contemporaine"], ["fantasy médiévale", "Fantasy médiévale"],
] as const;

interface AppleBook extends ChartEntry {
  description: string;
  ratingCount: number;
  rating?: number;
}

export function parseAppleSearch(json: unknown): AppleBook[] {
  const rows = (json as { results?: unknown } | null)?.results;
  if (!Array.isArray(rows)) return [];
  const seen = new Set<string>();
  const entries = rows.flatMap((r): AppleBook[] => {
    if (typeof r?.trackName !== "string" || typeof r.artistName !== "string" || typeof r.description !== "string") return [];
    const description = r.description.replace(/<[^>]+>|&[^; ]{1,8};/g, " ").trim();
    const french = description.match(/\b(?:une?|les|des|elle|dans|avec|pour|qui|que|est|sur|ses|aux|du)\b/gi)?.length ?? 0;
    const english = description.match(/\b(?:the|that|with|for|and|she|her|his|they|from|when|was)\b/gi)?.length ?? 0;
    const title = r.trackName.trim();
    const author = r.artistName.trim();
    if (!title || !author || french < 2 || french <= english || isNoise(title)) return [];
    return [{
      title, authors: author.split(/\s*[,&]\s*/), description,
      genres: Array.isArray(r.genres) ? r.genres.filter((g: unknown) => typeof g === "string" && g !== "Livres") : [],
      coverUrl: typeof r.artworkUrl100 === "string" ? r.artworkUrl100.replace(/\/\d+x\d+bb\./, "/300x450bb.") : undefined,
      ratingCount: typeof r.userRatingCount === "number" ? r.userRatingCount : 0,
      rating: typeof r.averageUserRating === "number" ? r.averageUserRating : undefined,
      releaseDate: typeof r.releaseDate === "string" ? r.releaseDate.slice(0, 10) : undefined,
    }];
  }).sort((a, b) => b.ratingCount - a.ratingCount).filter((entry) => {
    const key = norm(`${entry.title}|${entry.authors[0]}`);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const rated = entries.filter((entry) => entry.ratingCount >= 10);
  return rated.length >= 8 ? rated : entries;
}

export async function searchAppleFr(term: string, limit = 40) {
  const params = new URLSearchParams({ term, country: "fr", media: "ebook", limit: String(limit) });
  return parseAppleSearch(await throttled(() => getJson(`https://itunes.apple.com/search?${params}`, 12 * 3600)));
}

export function appleGenre(term: typeof APPLE_GENRES[number][0]) {
  return cachedList<ChartItem>(`apple-genre-${norm(term).replaceAll(" ", "-")}`, async (publish) =>
    resolveEntries((await searchAppleFr(term)).slice(0, 20), "fr", publish), { ttl: 12 * 3600_000 });
}
