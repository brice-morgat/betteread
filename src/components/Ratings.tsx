import type { MergedBook, ProviderId } from "@/lib/providers/types";

const LABEL: Record<ProviderId, string> = {
  openlibrary: "Open Library",
  googlebooks: "Google Books",
  hardcover: "Hardcover",
  goodreads: "Goodreads",
};

export function Ratings({ ratings }: { ratings: MergedBook["ratings"] }) {
  const entries = Object.entries(ratings) as [ProviderId, { rating: number; count?: number }][];
  if (!entries.length) return <p className="text-sm text-muted">Pas encore de note.</p>;
  return (
    <ul className="flex gap-2 overflow-x-auto pb-1">
      {entries.map(([p, r]) => (
        <li key={p} className="shrink-0 rounded-full border border-border px-3 py-1 text-sm">
          <span className="text-accent">★</span> {r.rating.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
          <span className="text-muted">
            {" "}
            · {LABEL[p]}
            {r.count ? ` (${r.count.toLocaleString("fr-FR")})` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}
