import Link from "next/link";
import { listCurrentReadings } from "@/lib/chapters";
import { CurrentReadingList } from "./CurrentReadingCard";

const SHOWN = 3;

/** Bandeau «En cours» de l'accueil (serveur). N'existe que s'il y a au moins une lecture en cours. */
export async function CurrentReadings({ userId }: { userId: string }) {
  const { items, totalCount } = await listCurrentReadings(userId, SHOWN).catch(() => ({ items: [], totalCount: 0 }));
  if (items.length === 0) return null;
  return (
    <section aria-label="Lectures en cours" className="mb-5">
      <h2 className="mb-3 font-serif text-xl font-semibold">En cours</h2>
      <CurrentReadingList items={items} />
      {totalCount > SHOWN && (
        <Link href="/lists#en-cours" className="mt-3 inline-flex min-h-11 items-center text-sm text-accent hover:underline">
          Voir mes {totalCount} lectures en cours
        </Link>
      )}
    </section>
  );
}
