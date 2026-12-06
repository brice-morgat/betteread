import Link from "next/link";
import { auth } from "@/auth";
import { LibraryGrid } from "@/components/LibraryGrid";
import { LibrarySections } from "@/components/LibrarySections";
import { ListCard } from "@/components/ListCard";
import { CreateListForm } from "@/components/ListsManager";
import { ReadingCard } from "@/components/ReadingCard";
import { ReadingGoalCard } from "@/components/ReadingGoalCard";
import { SyncGoodreadsButton } from "@/components/SyncGoodreadsButton";
import { healCovers } from "@/lib/coverHeal";
import { db } from "@/lib/db";
import { GOAL_MIN_YEAR, currentYear } from "@/lib/goals";
import { getGoalProgress, readCountsForYear } from "@/lib/goalsDb";
import { bookHrefSync, getState, listOverview } from "@/lib/library";

const parseAuthors = (s: string): string[] => {
  try {
    return JSON.parse(s);
  } catch {
    return [];
  }
};

export default async function ListsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const session = await auth();
  const userId = session!.user.id;

  const thisYear = currentYear();
  const maxYear = thisYear + 1;
  const asked = Math.floor(Number((await searchParams).year));
  const goalYear = Number.isFinite(asked) && asked >= GOAL_MIN_YEAR && asked <= maxYear ? asked : thisYear;
  const goal = await getGoalProgress(userId, goalYear);
  const goalCounts = goal ? undefined : await readCountsForYear(userId, goalYear);

  const link = await db.syncLink.findUnique({ where: { userId_provider: { userId, provider: "goodreads" } } });
  const shelves = await db.shelf.findMany({
    where: { userId, kind: { not: "custom" } },
    orderBy: { createdAt: "asc" },
    include: {
      items: {
        orderBy: { addedAt: "desc" },
        include: { book: { include: { externalRefs: true, reviews: { where: { userId }, select: { rating: true } } } } },
      },
    },
  });
  // Listes thématiques: 4 couvertures au plus par carte (pas de rapprochement de couvertures en cascade).
  const custom = await listOverview(userId);

  // Couvertures absentes ou devinées à l'import: on les remplace par celles des fournisseurs (comme la fiche).
  const allBooks = new Map([
    ...shelves.flatMap((s) => s.items.map((i) => [i.book.id, i.book] as const)),
    ...custom.flatMap((c) => c.books.map((b) => [b.id, b] as const)),
  ]);
  const healed = await healCovers([...allBooks.values()]);
  for (const book of allBooks.values()) {
    const url = healed.get(book.id);
    if (url) book.coverUrl = url;
  }

  const byKind = (kind: string) => shelves.find((s) => s.kind === kind);
  const reading = byKind("reading")?.items ?? [];
  const readingStates = await Promise.all(reading.map((i) => getState(userId, i.bookId)));

  const grid = (kind: string, empty: string) => <LibraryGrid key={kind} empty={empty} books={(byKind(kind)?.items ?? []).map(({ book, addedAt }) => ({
    href: bookHrefSync(book), title: book.title, authors: parseAuthors(book.authors), addedAt,
    coverUrl: healed.get(book.id) ?? book.coverUrl ?? undefined, rating: book.reviews[0]?.rating ?? null,
  }))} />;

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1 className="font-serif text-3xl font-semibold">Mes listes</h1>
        <SyncGoodreadsButton
          connected={!!link?.tokenHash}
          direct={!!link?.encryptedAuth}
          lastSyncAt={link?.lastSyncAt?.toISOString() ?? null}
        />
      </div>

      <ReadingGoalCard key={goalYear} progress={goal} year={goalYear} maxYear={maxYear} minYear={GOAL_MIN_YEAR} counts={goalCounts} />

      <LibrarySections sections={[
        { id: "en-cours", label: "En cours", count: reading.length, body: <>
        <Link href="/stats#minuteur" className="mb-3 inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm">Je lis</Link>
        {reading.length === 0 ? (
          <p className="text-sm text-muted">
            Aucune lecture en cours. Ouvrez un livre depuis <Link href="/" className="text-accent underline">Découvrir</Link> et
            appuyez sur « Commencer ».
          </p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {reading.map(({ book }, i) => (
              <ReadingCard
                key={book.id}
                bookId={book.id}
                href={bookHrefSync(book)}
                title={book.title}
                authors={parseAuthors(book.authors)}
                coverUrl={book.coverUrl ?? undefined}
                initial={readingStates[i]}
              />
            ))}
          </div>
        )}
      </> },
        { id: "a-lire", label: "À lire", count: byKind("to-read")?.items.length ?? 0, body: grid("to-read", "Votre pile à lire est vide.") },
        { id: "lus", label: "Lus", count: byKind("read")?.items.length ?? 0, body: grid("read", "Aucun livre terminé pour le moment.") },
        { id: "thematiques", label: "Listes thématiques", count: custom.length, body: <>
        {custom.length === 0 ? (
          <p className="text-sm text-muted">Aucune liste pour le moment: créez-en une ci-dessous, par exemple « Médiéval ».</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {custom.map((s) => (
              <li key={s.id}>
                <ListCard id={s.id} name={s.name} count={s.count} description={s.description} covers={s.books} />
              </li>
            ))}
          </ul>
        )}
        <h2 className="mb-3 font-serif text-xl font-semibold">Créer une liste</h2>
        <CreateListForm existing={custom.map((c) => c.name)} />
        </> }
      ]} />
    </div>
  );
}
