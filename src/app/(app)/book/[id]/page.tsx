import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { BookActions } from "@/components/BookActions";
import { BookCover } from "@/components/BookCover";
import { Ratings } from "@/components/Ratings";
import { NotesPanel } from "@/components/NotesPanel";
import { ReviewEditor } from "@/components/ReviewEditor";
import { customLists, getStateForMerged } from "@/lib/library";
import { getReview, listNotes } from "@/lib/notes";
import { enrichWithStored } from "@/lib/enrich";
import { getBookById } from "@/lib/providers/aggregate";

export default async function BookPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^(isbn|ol|gb)_[A-Za-z0-9_-]+$/.test(id)) notFound();
  const found = await getBookById(id);
  if (!found) notFound();
  const book = await enrichWithStored(found);

  const session = await auth();
  const userId = session!.user.id;
  const [library, lists] = await Promise.all([getStateForMerged(userId, book), customLists(userId)]);
  const [notes, review] = library.bookId
    ? await Promise.all([listNotes(userId, library.bookId), getReview(userId, library.bookId)])
    : [[], null];

  return (
    <>
      <Link href="/" className="text-sm text-muted hover:text-foreground">
        ← Retour
      </Link>
      <div className="mt-4 grid gap-8 md:grid-cols-[240px_1fr]">
        <BookCover src={book.coverUrl} title={book.title} className="w-48 md:w-full" />
        <div>
          <h1 className="font-serif text-3xl font-semibold md:text-4xl">{book.title}</h1>
          <p className="mt-1 text-lg text-muted">{book.authors.join(", ")}</p>
          <p className="mt-1 text-sm text-muted">
            {[book.publishedYear, book.pageCount && `${book.pageCount} pages`, book.isbn13 && `ISBN ${book.isbn13}`]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <div className="mt-4">
            <Ratings ratings={book.ratings} />
          </div>
          <div className="mt-6">
            <BookActions bookRef={book.id} initial={library} initialLists={lists} />
          </div>
          <h2 className="mt-8 font-serif text-xl font-semibold">Résumé</h2>
          <p className="mt-2 max-w-prose whitespace-pre-line leading-relaxed">
            {book.description ?? "Aucun résumé disponible."}
          </p>

          <section id="notes" className="mt-10 max-w-prose scroll-mt-6">
            <h2 className="mb-3 font-serif text-xl font-semibold">Mes notes de lecture</h2>
            <NotesPanel bookRef={book.id} initialNotes={notes} currentPage={library.progress?.currentPage} />
          </section>

          {(library.status === "read" || review) && (
            <section id="review" className="mt-10 max-w-prose scroll-mt-6">
              <h2 className="mb-1 font-serif text-xl font-semibold">Mon avis</h2>
              {!review && (
                <p className="mb-3 text-sm text-muted">
                  Vous avez terminé ce livre: donnez votre note et rédigez votre avis. Vos notes de lecture peuvent
                  servir de base.
                </p>
              )}
              <ReviewEditor bookRef={book.id} initial={review} notes={notes} />
            </section>
          )}
        </div>
      </div>
    </>
  );
}
