"use client";

import Link from "next/link";

import type { LibraryState } from "@/lib/library";
import { BookCover } from "./BookCover";
import { QuickNote } from "./QuickNote";
import { ProgressControl } from "./ProgressControl";
import { useLibrary } from "./useLibrary";

/** Livre en cours: couverture, barre de progression modifiable, bouton «Terminé». */
export function ReadingCard({
  bookId,
  href,
  title,
  authors,
  coverUrl,
  initial,
}: {
  bookId: string;
  href: string;
  title: string;
  authors: string[];
  coverUrl?: string;
  initial: LibraryState;
}) {
  const { state, error, call } = useLibrary(initial, []);


  return (
    <article className="grid grid-cols-[4rem_minmax(0,1fr)] items-center gap-x-4 rounded-2xl border border-border bg-surface p-4">
      <Link href={href} className="w-full">
        <BookCover src={coverUrl} title={title} className="w-full" />
      </Link>
      <div className="min-w-0 flex-1">
        <Link href={href} className="flex min-h-11 items-center break-words font-serif text-lg font-semibold hover:text-accent">
          {title}
        </Link>
        <p className="mb-3 line-clamp-1 text-sm text-muted">{authors.join(", ")}</p>
      </div>
      <div className="col-span-2 mt-3 min-w-0">
        <ProgressControl
          state={state}
          onSave={(v) => call({ action: "progress", ref: bookId, ...v })}
          onFinish={() => call({ action: "status", ref: bookId, status: "read" })}
        />
        {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <QuickNote bookRef={bookId} currentPage={state.progress?.currentPage} />
          <Link href={`${href}#notes`} className="inline-flex min-h-11 items-center px-2 text-sm text-muted hover:text-foreground">Voir mes notes</Link>
        </div>
      </div>
    </article>
  );
}
