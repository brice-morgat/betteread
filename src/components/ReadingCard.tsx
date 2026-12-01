"use client";

import Link from "next/link";
import { useState } from "react";
import type { LibraryState } from "@/lib/library";
import { BookCover } from "./BookCover";
import { NoteComposer } from "./NoteComposer";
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
  const [noting, setNoting] = useState(false);

  return (
    <article className="flex gap-4 rounded-xl border border-border bg-surface p-4">
      <Link href={href} className="w-20 shrink-0 sm:w-24">
        <BookCover src={coverUrl} title={title} className="w-full" />
      </Link>
      <div className="min-w-0 flex-1">
        <Link href={href} className="line-clamp-2 font-medium hover:text-accent">
          {title}
        </Link>
        <p className="mb-3 line-clamp-1 text-sm text-muted">{authors.join(", ")}</p>
        <ProgressControl
          state={state}
          onSave={(v) => call({ action: "progress", ref: bookId, ...v })}
          onFinish={() => call({ action: "status", ref: bookId, status: "read" })}
        />
        {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
        <div className="mt-3 border-t border-border pt-3">
          <button
            onClick={() => setNoting((v) => !v)}
            aria-expanded={noting}
            className="text-sm text-accent hover:underline"
          >
            {noting ? "Fermer" : "+ Ajouter une note"}
          </button>
          <Link href={`${href}#notes`} className="ml-4 text-sm text-muted hover:text-foreground">
            Voir mes notes
          </Link>
          {noting && (
            <div className="mt-2">
              <NoteComposer
                bookRef={bookId}
                defaultPage={state.progress?.currentPage}
                autoFocus
                onSaved={() => setNoting(false)}
              />
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
