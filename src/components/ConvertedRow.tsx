import { CoverSection } from "@/components/BookBrowser";
import { COMFORTABLE_ROW, isRowIncomplete, type RowDef } from "@/lib/discover";

/**
 * Rangée française obtenue par conversion. Sans assez de livres elle disparaît; incomplète et courte,
 * elle le dit discrètement. Jamais de message d'erreur.
 */
export async function ConvertedRow({ row }: { row: RowDef }) {
  const items = await row.load().catch(() => []);
  if (items.length < row.min) return null;
  const searching = items.length < COMFORTABLE_ROW && isRowIncomplete(row.key);
  return (
    <div>
      <CoverSection title={row.title} items={items} />
      {searching && <p className="mt-2 text-sm text-muted">Quelques titres sont encore en cours de recherche.</p>}
    </div>
  );
}
