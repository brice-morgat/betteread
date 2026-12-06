/* eslint-disable @next/next/no-img-element */
import { mosaicCovers } from "@/lib/listSort";

/** Mosaïque 2x2 des couvertures d'une liste (tuile neutre quand il n'y en a pas). Décorative: le nom de la liste suffit. */
export function ShelfCoverMosaic({ covers, className = "" }: { covers: { coverUrl?: string | null }[]; className?: string }) {
  return (
    <div aria-hidden="true" className={`grid aspect-square grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden rounded-lg bg-border ${className}`}>
      {mosaicCovers(covers, 4).map((url, i) =>
        url ? (
          <img key={i} src={url} alt="" loading="lazy" className="h-full w-full bg-border object-cover" />
        ) : (
          <div key={i} className="bg-surface" />
        ),
      )}
    </div>
  );
}
