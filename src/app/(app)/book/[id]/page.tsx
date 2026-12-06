import Link from "next/link";
import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { BookActions } from "@/components/BookActions";
import { BookCover } from "@/components/BookCover";
import { GenreTags } from "@/components/GenreTags";
import { TropeTags } from "@/components/TropeTags";
import { Ratings }from "@/components/Ratings";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { ExpandableText } from "@/components/ExpandableText";
import { ChapterList } from "@/components/ChapterList";
import { ChapterRecap } from "@/components/ChapterRecap";
import { NotesPanel } from "@/components/NotesPanel";
import { ReviewEditor } from "@/components/ReviewEditor";
import { customLists, getStateForMerged } from "@/lib/library";
import { buildRecap } from "@/lib/chapterRecap";
import { EMPTY_CHAPTERS, getChapterState } from "@/lib/chapters";
import { getReview, listNotes } from "@/lib/notes";
import { loadBook } from "@/lib/bookFallback";
import { listTags } from "@/lib/bookTags";
import { getLang } from "@/lib/lang";
import { detectTropes, withoutTropeGenres } from "@/lib/tropes";
import { goodreadsReviewUrl } from "@/lib/goodreadsLinks";
import { ProviderUnavailableError } from "@/lib/providers/http";

export default async function BookPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^(isbn|ol|gb)_[A-Za-z0-9_-]+$/.test(id)) notFound();
  let book;
  try {
    book = await loadBook(id);
  } catch (e) {
    if (!(e instanceof ProviderUnavailableError)) throw e;
    return (
      <>
        <Link href="/" className="text-sm text-muted hover:text-foreground">
          ← Retour
        </Link>
        <p className="mt-4 text-muted">{e.message}</p>
      </>
    );
  }
  if (!book) notFound();

  const session = await auth();
  const userId = session!.user.id;
  const [library, lists] = await Promise.all([getStateForMerged(userId, book), customLists(userId)]);
  const [notes, review, chapters] = library.bookId
    ? await Promise.all([
        listNotes(userId, library.bookId),
        getReview(userId, library.bookId),
        getChapterState(userId, library.bookId),
      ])
    : [[], null, EMPTY_CHAPTERS];
  // Chapitres: dès qu'on lit (ou a lu) le livre, ou si le nombre est déjà défini.
  const showChapters = !!library.bookId && (library.status === "reading" || library.status === "read" || chapters.total !== null);
  // Récap: livre terminé et au moins une note rattachée à un chapitre; sinon la section n'existe pas.
  const recap = library.status === "read" ? buildRecap(notes, chapters.total, chapters.titles) : null;
  const goodreadsUrl = await goodreadsReviewUrl(library.bookId, book);
  const lang = await getLang();
  const personalTropes = library.bookId ? await listTags(userId, library.bookId) : [];
  const detectedTropes = detectTropes({
    title: book.title,
    authors: book.authors,
    description: book.description,
    genres: book.genres,
  });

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
          <GenreTags genres={withoutTropeGenres(book.genres)} />
          <TropeTags bookRef={book.id} detected={detectedTropes} initialPersonal={personalTropes} lang={lang} />
          <div className="mt-4">
            <Ratings ratings={book.ratings} />
          </div>
          <div className="mt-6">
            <BookActions bookRef={book.id} initial={library} initialLists={lists} />
          </div>
          <CollapsibleSection id="resume" title="Résumé" className="mt-8 max-w-prose scroll-mt-6">
            <ExpandableText text={book.description ?? "Aucun résumé disponible."} />
          </CollapsibleSection>

          {showChapters && (
            <CollapsibleSection id="chapitres" title="Tous les chapitres">
              <ChapterList
                bookRef={book.id}
                initial={chapters}
                notes={notes}
                status={library.status}
                currentPage={library.progress?.currentPage}
              />
            </CollapsibleSection>
          )}

          <CollapsibleSection id="notes" title="Mes notes de lecture">
            <NotesPanel
              bookRef={book.id}
              initialNotes={notes}
              currentPage={library.progress?.currentPage}
              chapterTotal={chapters.total}
            />
          </CollapsibleSection>

          {recap && !recap.isEmpty && (
            <CollapsibleSection id="recap" title="Récap de mes chapitres">
              <ChapterRecap recap={recap} title={book.title} total={chapters.total} />
            </CollapsibleSection>
          )}

          {(library.status === "read" || review) && (
            <CollapsibleSection id="review" title="Mon avis">
              {!review && (
                <p className="mb-3 text-sm text-muted">
                  Vous avez terminé ce livre: donnez votre note et rédigez votre avis. Vos notes de lecture peuvent
                  servir de base.
                </p>
              )}
              <ReviewEditor bookRef={book.id} initial={review} notes={notes} goodreadsUrl={goodreadsUrl} />
            </CollapsibleSection>
          )}
        </div>
      </div>
    </>
  );
}
