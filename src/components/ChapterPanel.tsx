"use client";

import { useEffect, useRef } from "react";
import type { NoteDTO } from "@/lib/schemas";
import { DiscussionSection } from "./DiscussionSection";
import { NotesPanel } from "./NotesPanel";

/** Panneau d'un chapitre: lu / non lu, chapitre suivant, notes du chapitre, saisie d'une note et discussion. */
export function ChapterPanel({
  bookRef,
  chapter,
  title: chapterName,
  total,
  read,
  waiting,
  busy,
  notes,
  currentPage,
  onToggleRead,
  onNext,
  onNotesChange,
  unread = 0,
}: {
  bookRef: string;
  chapter: number;
  /** Titre du chapitre (personnalisé ou «Chapitre n»). */
  title: string;
  total: number;
  read: boolean;
  /** Le dernier état de ce chapitre attend d'être envoyé (hors ligne). */
  waiting: boolean;
  busy: boolean;
  notes: NoteDTO[];
  currentPage?: number | null;
  onToggleRead: () => void;
  onNext: (chapter: number) => void;
  onNotesChange: () => void;
  /** Messages non lus de la discussion de ce chapitre (calculés côté serveur, chapitre lu seulement). */
  unread?: number;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [chapter]);

  return (
    <div role="region" aria-label={chapterName} className="mt-3 space-y-4 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h3 ref={heading} tabIndex={-1} className="font-serif text-lg font-semibold outline-none">
            {chapterName}
          </h3>
          <p className="text-sm text-muted">
            {read ? "Lu" : "Non lu"}
            {waiting && " · en attente de synchronisation"}
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          aria-pressed={read}
          onClick={onToggleRead}
          className={`min-h-11 rounded-lg px-4 text-sm font-medium disabled:opacity-50 ${
            read ? "border border-border hover:border-accent" : "bg-accent text-accent-foreground"
          }`}
        >
          {read ? "Remettre en non lu" : "Marquer comme lu"}
        </button>
      </div>
      {read && chapter < total && (
        <button type="button" onClick={() => onNext(chapter + 1)} className="min-h-11 text-sm text-accent hover:underline">
          Chapitre suivant →
        </button>
      )}
      <NotesPanel
        key={chapter}
        bookRef={bookRef}
        initialNotes={notes}
        currentPage={currentPage}
        chapter={chapter}
        onChange={onNotesChange}
      />
      <DiscussionSection key={`d${chapter}`} bookRef={bookRef} chapter={chapter} chapterName={chapterName} read={read} unread={unread} />
    </div>
  );
}
