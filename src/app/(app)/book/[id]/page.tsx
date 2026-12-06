import Link from "next/link";
import { AppHeader } from "@/components/AppHeader";
import { EditorSheet } from "@/components/EditorSheet";
import { notFound } from "next/navigation";
import { auth } from "@/auth";
import { BookActions } from "@/components/BookActions";
import { BookCover } from "@/components/BookCover";
import { OriginalEditionLink } from "@/components/OriginalEditionLink";
import { GenreTags } from "@/components/GenreTags";
import { TropeTags } from "@/components/TropeTags";
import { Ratings } from "@/components/Ratings";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { ExpandableText } from "@/components/ExpandableText";
import { ChapterList } from "@/components/ChapterList";
import { ChapterRecap } from "@/components/ChapterRecap";
import { NotesPanel } from "@/components/NotesPanel";
import { ReviewEditor } from "@/components/ReviewEditor";
import { SharedReviews } from "@/components/SharedReviews";
import { SharedReviewThread } from "@/components/SharedReviewThread";
import { reviewSectionData } from "@/lib/social/reviews";
import { customLists, getStateForMerged } from "@/lib/library";
import { buildRecap } from "@/lib/chapterRecap";
import { EMPTY_CHAPTERS, getChapterState } from "@/lib/chapters";
import { getChapterUnread } from "@/lib/social/discussions";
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
        <Link href="/" className="inline-flex min-h-11 items-center text-sm text-muted hover:text-foreground">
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
  // Pastilles des discussions: chapitres lus seulement (filtré côté serveur).
  const chapterUnread = showChapters && library.bookId ? await getChapterUnread(userId, library.bookId) : {};
  // Récap: livre terminé et au moins une note rattachée à un chapitre; sinon la section n'existe pas.
  const recap = library.status === "read" ? buildRecap(notes, chapters.total, chapters.titles) : null;
  const goodreadsUrl = await goodreadsReviewUrl(library.bookId, book);
  const lang = await getLang();
  const personalTropes = library.bookId ? await listTags(userId, library.bookId) : [];
  // Avis: partage, avis des amis, réponses reçues, condensé de fin de livre.
  const reviewSocial = library.bookId
    ? await reviewSectionData(userId, library.bookId, library.status === "read", notes, chapters.titles)
    : null;
  const ownThread = !!reviewSocial?.mine && (reviewSocial.share.visibility === "friends" || reviewSocial.mine.commentCount > 0);
  const detectedTropes = detectTropes({
    title: book.title,
    authors: book.authors,
    description: book.description,
    genres: book.genres,
  });

  return (
    <>
      <AppHeader backHref="/lists" title="Fiche du livre" action={<Link href="/stats#minuteur" className="inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium">Je lis</Link>} />
      <div className={library.status === "reading" ? "pb-16 md:pb-0" : undefined}>
        <div className="grid grid-cols-[minmax(5rem,28%)_minmax(0,1fr)] items-start gap-x-4 gap-y-5 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-x-8">
          <div className="lg:sticky lg:top-6 lg:row-span-2">
            <BookCover src={book.coverUrl} title={book.title} className="w-full" />
          </div>
          <div className="min-w-0 self-center">
            <h2 className="break-words font-serif text-2xl font-semibold leading-tight md:text-4xl">{book.title}</h2>
            <p className="mt-2 break-words text-base text-muted">{book.authors.join(", ")}</p>
            <p className="mt-2 text-sm text-muted">
              {[book.publishedYear, book.pageCount && `${book.pageCount} pages`].filter(Boolean).join(" · ")}
            </p>
          </div>
          <div className="col-span-2 min-w-0 lg:col-span-1">
          <BookActions bookRef={book.id} initial={library} initialLists={lists} readingDock chapterTotal={chapters.total} />
          <GenreTags genres={withoutTropeGenres(book.genres)} />
          <TropeTags bookRef={book.id} detected={detectedTropes} initialPersonal={personalTropes} lang={lang} />
          <div className="mt-4">
            <Ratings ratings={book.ratings} />
          </div>
          <OriginalEditionLink isbn13={book.isbn13} />
          {book.isbn13 && <p className="mt-3 text-xs text-muted">ISBN {book.isbn13}</p>}
          <CollapsibleSection id="resume" title="Résumé" className="mt-8 max-w-prose scroll-mt-6">
            <ExpandableText text={book.description ?? "Aucun résumé disponible."} />
          </CollapsibleSection>

          {showChapters && (
            <CollapsibleSection id="chapitres" title="Tous les chapitres" revealPrefix="chapitre-">
              <ChapterList
                bookRef={book.id}
                initial={chapters}
                notes={notes}
                status={library.status}
                currentPage={library.progress?.currentPage}
                unread={chapterUnread}
              />
            </CollapsibleSection>
          )}

          <CollapsibleSection id="notes" title={`Mes notes de lecture (${notes.length})`} defaultOpen={false}>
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
              <EditorSheet title={review ? "Modifier mon avis" : "Rédiger mon avis"}>
              <ReviewEditor
                bookRef={book.id}
                initial={review}
                notes={notes}
                goodreadsUrl={goodreadsUrl}
                share={reviewSocial?.share}
                condense={reviewSocial?.condense}
              />
              </EditorSheet>
            </CollapsibleSection>
          )}

          {/* Ancre #avis-amis: cible des notifications (partage d'un ami, réponse à mon avis). */}
          {reviewSocial && (reviewSocial.friends.items.length > 0 || ownThread) && (
            <CollapsibleSection id="avis-amis" title="Avis de mes amis">
              {ownThread && reviewSocial.mine && (
                <div className="mb-6">
                  <h3 className="text-sm font-medium text-muted">
                    Réponses à mon avis{reviewSocial.share.visibility === "friends" ? "" : " (avis privé: réponses masquées pour mes amis)"}
                  </h3>
                  <SharedReviewThread
                    reviewId={reviewSocial.mine.id}
                    initialCount={reviewSocial.mine.commentCount}
                    canReply={reviewSocial.share.visibility === "friends"}
                  />
                </div>
              )}
              {reviewSocial.friends.items.length > 0 && <SharedReviews bookRef={book.id} initial={reviewSocial.friends} />}
            </CollapsibleSection>
          )}
          </div>
        </div>
      </div>
    </>
  );
}
