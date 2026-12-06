"use client";

import { forwardRef } from "react";
import { rowLabel } from "../lib/chaptersCore";
import { UnreadBadge } from "./UnreadBadge";

/** Libellé lu par les lecteurs d'écran (la couleur ne porte jamais seule l'information). */
export function squareLabel(chapter: number, read: boolean, noteCount: number, unread: number, title?: string): string {
  return rowLabel(title ?? `Chapitre ${chapter}`, read, noteCount, unread);
}

/** Un chapitre: 44 px. Non lu en gras avec bordure d'accent; lu en normal, atténué, avec une coche. */
export const ChapterSquare = forwardRef<
  HTMLButtonElement,
  {
    chapter: number;
    read: boolean;
    hasNotes: boolean;
    /** Nombre de notes (pour le libellé); à défaut, une seule si `hasNotes`. */
    noteCount?: number;
    selected: boolean;
    unread?: number;
    /** Titre du chapitre pour le libellé (défaut «Chapitre n»). */
    title?: string;
    /** Chapitre à venir: fermé tant que ceux d'avant ne sont pas lus. */
    locked?: boolean;
    onClick: () => void;
  }
>(function ChapterSquare({ chapter, read, hasNotes, noteCount, selected, unread = 0, title, locked = false, onClick }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      aria-disabled={locked || undefined}
      aria-pressed={selected}
      aria-label={
        squareLabel(chapter, read, hasNotes ? (noteCount ?? 1) : 0, unread, title) +
        (locked ? ", verrouillé: confirmer d'avoir lu les chapitres précédents" : "")
      }
      data-chapter={chapter}
      className={`relative h-11 w-11 rounded-md border text-sm tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${locked ? "flex cursor-pointer flex-col items-center justify-center gap-0.5 opacity-50 " : ""}${
        read
          ? "border-transparent bg-border/40 font-normal text-muted"
          : "border-accent bg-surface font-bold text-foreground"
      } ${selected ? "ring-2 ring-accent" : ""}`}
    >
      {locked && (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="mx-auto h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="5" y="11" width="14" height="10" rx="2" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
      )}
      <span className={locked ? "block text-xs leading-none" : undefined}>{chapter}</span>
      {read && (
        <span aria-hidden="true" className="absolute bottom-0.5 right-1 text-[10px] leading-none">
          ✓
        </span>
      )}
      {hasNotes && <span aria-hidden="true" className="absolute bottom-1 left-1 h-1.5 w-1.5 rounded-full bg-accent" />}
      <UnreadBadge count={unread} />
    </button>
  );
});
