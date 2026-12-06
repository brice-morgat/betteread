import Link from "next/link";
import { bookCount } from "@/lib/listSort";
import { ShelfCoverMosaic } from "./ShelfCoverMosaic";

/** Carte d'une liste thématique sur /lists: mosaïque, nom, nombre de livres, description sur 2 lignes. */
export function ListCard({
  id,
  name,
  count,
  description,
  covers,
}: {
  id: string;
  name: string;
  count: number;
  description: string | null;
  covers: { coverUrl?: string | null }[];
}) {
  return (
    <Link
      href={`/lists/${id}`}
      className="group flex gap-3 rounded-xl border border-border bg-surface p-3 transition hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:flex-col"
    >
      <ShelfCoverMosaic covers={covers} className="w-24 shrink-0 sm:w-full" />
      <div className="min-w-0 flex-1">
        <h3 className="line-clamp-2 font-serif text-lg font-semibold">{name}</h3>
        <p className="text-sm text-muted">{bookCount(count)}</p>
        {description && <p className="mt-1 line-clamp-2 text-sm">{description}</p>}
      </div>
    </Link>
  );
}
