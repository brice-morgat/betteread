import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { ExpandableText } from "@/components/ExpandableText";
import { DeleteListButton, EditListForm, ListSortSelect } from "@/components/ListsManager";
import { ShelfBooks } from "@/components/ShelfBooks";
import { healCovers } from "@/lib/coverHeal";
import { bookHrefSync, getList } from "@/lib/library";
import { bookCount } from "@/lib/listSort";

export default async function ListPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const userId = session!.user.id;
  const { id } = await params;

  // Liste d'un autre utilisateur ou inexistante: même réponse (404), rien ne fuit.
  const list = await getList(userId, id);
  if (!list) notFound();
  const { shelf, books } = list;

  const healed = await healCovers(books.map((b) => b.book));
  for (const { book } of books) {
    const url = healed.get(book.id);
    if (url) book.coverUrl = url;
  }
  const fromGoodreads = shelf.source === "goodreads";

  return (
    <div className="space-y-6">
      <p>
        <Link href="/lists" className="inline-flex min-h-11 items-center text-sm text-accent underline-offset-2 hover:underline">
          ← Mes listes
        </Link>
      </p>

      <header className="space-y-3">
        <h1 className="font-serif text-3xl font-semibold">{shelf.name}</h1>
        <p className="text-sm text-muted">
          {bookCount(books.length)}
          {fromGoodreads && " · synchronisée depuis Goodreads: l'ajout de livres reste local"}
        </p>
        {shelf.description && <ExpandableText text={shelf.description} />}
        <div className="flex flex-wrap items-center gap-2">
          <EditListForm
            shelfId={shelf.id}
            name={shelf.name}
            description={shelf.description}
            fromGoodreads={fromGoodreads}
          />
          <DeleteListButton shelfId={shelf.id} name={shelf.name} redirectTo="/lists" />
        </div>
      </header>

      {books.length > 1 && <ListSortSelect shelfId={shelf.id} sort={shelf.sort} />}

      <ShelfBooks
        shelfId={shelf.id}
        shelfName={shelf.name}
        books={books.map((b) => ({
          id: b.book.id,
          title: b.book.title,
          authors: b.authors,
          coverUrl: b.book.coverUrl ?? undefined,
          href: bookHrefSync(b.book),
          status: b.status,
        }))}
      />
    </div>
  );
}
