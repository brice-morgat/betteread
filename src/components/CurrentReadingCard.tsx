"use client";

import Link from "next/link";
import { useState } from "react";
import type { CurrentReading } from "@/lib/chapters";
import { BookCover } from "./BookCover";
import { ChapterGrid } from "./ChapterGrid";


/** Une lecture en cours: couverture, titre, progression et carrés de chapitres (panneau en place). */
function CurrentReadingCard({
  item,
  selected,
  onSelect,
}: {
  item: CurrentReading;
  selected: number | null;
  onSelect: (chapter: number | null) => void;
}) {
  return (
    <article className="flex gap-4 rounded-xl border border-border bg-surface p-4">
      <Link href={item.href} className="w-14 shrink-0">
        <BookCover src={item.coverUrl} title={item.title} className="w-full" />
      </Link>
      <div className="min-w-0 flex-1 space-y-3">
        <div>
          <Link href={item.href} className="line-clamp-2 font-medium hover:text-accent">
            {item.title}
          </Link>
          <p className="line-clamp-1 text-sm text-muted">{item.authors.join(", ")}</p>
        </div>
        <div className="flex items-center gap-3">
          <div
            role="progressbar"
            aria-label={`Progression de ${item.title}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={item.percent}
            className="h-1.5 flex-1 overflow-hidden rounded-full bg-border"
          >
            <div className="h-full bg-accent" style={{ width: `${item.percent}%` }} />
          </div>
          <span className="w-10 text-right text-sm tabular-nums">{item.percent} %</span>
        </div>
        <ChapterGrid
          bookRef={item.bookId}
          initial={item.chapters}
          notes={item.notes}
          currentPage={null}
          href={item.href}
          selected={selected}
          onSelect={onSelect}
        />
      </div>
    </article>
  );
}

/** Les cartes du bandeau: un seul panneau de chapitre ouvert pour l'ensemble. */
export function CurrentReadingList({ items }: { items: CurrentReading[] }) {
  const [open, setOpen] = useState<{ bookId: string; chapter: number } | null>(null);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {items.map((item) => (
        <CurrentReadingCard
          key={item.bookId}
          item={item}
          selected={open?.bookId === item.bookId ? open.chapter : null}
          onSelect={(chapter) => setOpen(chapter === null ? null : { bookId: item.bookId, chapter })}
        />
      ))}
    </div>
  );
}
