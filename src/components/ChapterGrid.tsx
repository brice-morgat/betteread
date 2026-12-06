"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { chapterTitle, compactWindow, isLocked, type ChapterStateDTO, visibleReadCount } from "@/lib/chaptersCore";
import type { NoteDTO } from "@/lib/schemas";
import { ChapterPanel } from "./ChapterPanel";
import { ChapterSquare } from "./ChapterSquare";
import { useChapters } from "./useChapters";

const COMPACT_MAX = 8;

/**
 * Version compacte (accueil): au plus 8 carrés à partir du premier non lu, et panneau du chapitre ouvert
 * (un seul à la fois). La liste complète de la fiche du livre est ChapterList.
 */
export function ChapterGrid({
  bookRef,
  initial,
  notes,
  currentPage,
  href,
  unread,
  selected: controlledSelected,
  onSelect,
}: {
  bookRef: string;
  initial: ChapterStateDTO;
  notes: NoteDTO[];
  currentPage?: number | null;
  /** Fiche du livre (liens «…», «Voir la fiche», réglage des chapitres). */
  href?: string;
  /** Messages non lus par chapitre (discussions des amis; chapitres lus seulement). */
  unread?: Record<number, number>;
  /** Chapitre ouvert, quand le parent le gère (un seul panneau pour plusieurs livres). */
  selected?: number | null;
  onSelect?: (chapter: number | null) => void;
}) {
  const { state, view, message, error, busy, setRead, readBefore, refresh } = useChapters(bookRef, initial);
  const [inner, setInner] = useState<number | null>(null);
  const selected = controlledSelected !== undefined ? controlledSelected : inner;
  const select = onSelect ?? setInner;
  const container = useRef<HTMLDivElement>(null);

  const total = state.total;
  const detailsHref = `${href ?? ""}#chapitres`;

  if (total === null) {
    return (
      <Link href={detailsHref} className="text-sm text-muted hover:text-accent hover:underline">
        Indiquer le nombre de chapitres
      </Link>
    );
  }

  const readCount = visibleReadCount([...view.read], total);
  const allRead = readCount === total;
  const win = compactWindow([...view.read], total, COMPACT_MAX);

  const close = () => {
    const was = selected;
    select(null);
    if (was !== null) {
      requestAnimationFrame(() =>
        container.current?.querySelector<HTMLButtonElement>(`[data-chapter="${was}"]`)?.focus(),
      );
    }
  };

  return (
    <div
      ref={container}
      className="min-w-0 space-y-3"
      onKeyDown={(e) => {
        if (e.key === "Escape" && selected !== null) {
          e.stopPropagation();
          close();
        }
      }}
    >
      {allRead ? (
        <p className="text-sm text-muted">
          Tous les chapitres sont lus.{" "}
          <Link href={href ?? "#"} className="text-accent hover:underline">
            Voir la fiche
          </Link>
        </p>
      ) : (
        <div role="group" aria-label="Chapitres" className="grid grid-cols-[repeat(auto-fill,44px)] gap-2">
          {win.chapters.map((c) => (
            <ChapterSquare
              key={c}
              chapter={c}
              title={chapterTitle(state.titles, c)}
              read={view.read.has(c)}
              hasNotes={(view.noteCounts[c] ?? 0) > 0}
              noteCount={view.noteCounts[c]}
              selected={selected === c}
              unread={unread?.[c] ?? 0}
              locked={isLocked([...view.read], total, c)}
              onClick={async () => {
                if (isLocked([...view.read], total, c)) {
                  const missing = Array.from({ length: c - 1 }, (_, i) => i + 1).filter((n) => !view.read.has(n));
                  const range =
                    missing.length === 1 ? `le chapitre ${missing[0]}` : `les chapitres ${missing[0]} à ${missing[missing.length - 1]}`;
                  if (!window.confirm(`Confirmez-vous avoir lu ${range} ? Ils seront marqués comme lus.`)) return;
                  if (await readBefore(c)) select(c);
                  return;
                }
                if (selected === c) close();
                else select(c);
              }}
            />
          ))}
          {win.hasMore && (
            <Link
              href={detailsHref}
              aria-label="Voir tous les chapitres"
              className="flex h-11 w-11 items-center justify-center rounded-md text-muted hover:text-accent"
            >
              …
            </Link>
          )}
        </div>
      )}

      <p role="status" className="text-sm text-muted empty:hidden">
        {message}
      </p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      {selected !== null && selected <= total && !isLocked([...view.read], total, selected) && (
        <>
          <ChapterPanel
            bookRef={bookRef}
            chapter={selected}
            title={chapterTitle(state.titles, selected)}
            total={total}
            read={view.read.has(selected)}
            waiting={view.waiting.has(selected)}
            busy={busy}
            notes={notes}
            currentPage={currentPage}
            onToggleRead={() => setRead(selected, !view.read.has(selected))}
            onNext={(c) => select(c)}
            onNotesChange={refresh}
            unread={unread?.[selected] ?? 0}
          />
          {href && (
            <Link href={href} className="inline-block text-sm text-accent hover:underline">
              Voir la fiche
            </Link>
          )}
        </>
      )}
    </div>
  );
}
