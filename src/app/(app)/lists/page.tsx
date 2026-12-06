import Link from "next/link";
import { auth } from "@/auth";
import { BookCover } from "@/components/BookCover";
import { CreateListForm, DeleteListButton } from "@/components/ListsManager";
import { ReadingCard } from "@/components/ReadingCard";
import { SyncGoodreadsButton } from "@/components/SyncGoodreadsButton";
import { db } from "@/lib/db";
import { bookHrefSync, getState } from "@/lib/library";

const parseAuthors = (s: string): string[] => {
  try {
    return JSON.parse(s);
  } catch {
    return [];
  }
};

export default async function ListsPage() {
  const session = await auth();
  const userId = session!.user.id;

  const link = await db.syncLink.findUnique({ where: { userId_provider: { userId, provider: "goodreads" } } });
  const shelves = await db.shelf.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
    include: {
      items: {
        orderBy: { addedAt: "desc" },
        include: { book: { include: { externalRefs: true } } },
      },
    },
  });

  const byKind = (kind: string) => shelves.find((s) => s.kind === kind);
  const reading = byKind("reading")?.items ?? [];
  const readingStates = await Promise.all(reading.map((i) => getState(userId, i.bookId)));
  const custom = shelves.filter((s) => s.kind === "custom");

  const row = (items: typeof reading, empty: string) =>
    items.length === 0 ? (
      <p className="text-sm text-muted">{empty}</p>
    ) : (
      <div className="-mx-5 flex snap-x gap-4 overflow-x-auto px-5 pb-3">
        {items.map(({ book }) => (
          <Link key={book.id} href={bookHrefSync(book)} className="group w-28 shrink-0 snap-start sm:w-32">
            <BookCover
              src={book.coverUrl ?? undefined}
              title={book.title}
              className="w-full transition group-hover:-translate-y-1 group-hover:shadow-lg"
            />
            <p className="mt-2 line-clamp-2 text-sm font-medium">{book.title}</p>
          </Link>
        ))}
      </div>
    );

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

      <section>
        <h2 className="mb-3 font-serif text-xl font-semibold">En cours ({reading.length})</h2>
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
      </section>

      <section>
        <h2 className="mb-3 font-serif text-xl font-semibold">À lire ({byKind("to-read")?.items.length ?? 0})</h2>
        {row(byKind("to-read")?.items ?? [], "Votre pile à lire est vide.")}
      </section>

      <section>
        <h2 className="mb-3 font-serif text-xl font-semibold">Lus ({byKind("read")?.items.length ?? 0})</h2>
        {row(byKind("read")?.items ?? [], "Aucun livre terminé pour le moment.")}
      </section>

      {custom.map((s) => (
        <section key={s.id}>
          <div className="mb-3 flex items-baseline gap-3">
            <h2 className="font-serif text-xl font-semibold">
              {s.name} ({s.items.length})
            </h2>
            <DeleteListButton shelfId={s.id} name={s.name} />
          </div>
          {row(s.items, "Liste vide: ajoutez des livres depuis leur fiche.")}
        </section>
      ))}

      <section>
        <h2 className="mb-3 font-serif text-xl font-semibold">Créer une liste</h2>
        <CreateListForm />
      </section>
    </div>
  );
}
