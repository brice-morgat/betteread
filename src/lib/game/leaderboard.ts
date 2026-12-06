/** Classement entre amis: rangs avec ex æquo, fenêtre autour de « moi », critères visibles (spec 5). */

export const CRITERIA = ["time", "books", "pages", "xp"] as const;
export type Criterion = (typeof CRITERIA)[number];
export const CRITERION_LABELS: Record<Criterion, string> = { time: "Temps", books: "Livres", pages: "Pages", xp: "XP" };
export const FULL_LIST_MAX = 50;

/** Masquer son temps masque aussi les pages (elles permettraient de le déduire). */
export const availableCriteria = (showTimes: boolean): Criterion[] => (showTimes ? [...CRITERIA] : ["books", "xp"]);

export interface RankInput { key: string; alias: string; value: number; secondary: number; me: boolean }
export interface RankedRow extends RankInput { rank: number | null; tie: boolean }

/** Rang de compétition standard ([10, 8, 8, 5] -> [1, 2, 2, 4]); 0 = sans rang, en bas. Le viewer n'est pas favorisé. */
export function rankRows(rows: RankInput[]): RankedRow[] {
  const sorted = [...rows].sort((a, b) =>
    b.value - a.value || b.secondary - a.secondary ||
    a.alias.localeCompare(b.alias, "fr", { sensitivity: "base" }) || a.key.localeCompare(b.key));
  const count = new Map<number, number>();
  for (const r of sorted) count.set(r.value, (count.get(r.value) ?? 0) + 1);
  let rank = 0;
  return sorted.map((r, i) => {
    if (i === 0 || sorted[i - 1].value !== r.value) rank = i + 1;
    return { ...r, rank: r.value > 0 ? rank : null, tie: r.value > 0 && count.get(r.value)! > 1 };
  });
}

/** Liste entière jusqu'à 50; au-delà le top 20 + ±3 autour de moi, avec un séparateur (`gapBefore`). */
export function windowAround<T extends object>(rows: T[], meIndex: number, top = 20, around = 3): (T & { gapBefore?: boolean })[] {
  const list = rows as (T & { gapBefore?: boolean })[];
  if (list.length <= FULL_LIST_MAX) return list;
  const keep = new Set<number>();
  for (let i = 0; i < Math.min(top, list.length); i++) keep.add(i);
  if (meIndex >= 0) for (let i = meIndex - around; i <= meIndex + around; i++) if (i >= 0 && i < list.length) keep.add(i);
  const idx = [...keep].sort((a, b) => a - b);
  return idx.map((i, k) => (k > 0 && idx[k - 1] !== i - 1 ? { ...list[i], gapBefore: true } : list[i]));
}

/** Ex æquo: « 2e ex æquo ». */
export const rankLabel = (r: Pick<RankedRow, "rank" | "tie">) => (r.rank === null ? "–" : `${r.rank}${r.rank === 1 ? "er" : "e"}${r.tie ? " ex æquo" : ""}`);
