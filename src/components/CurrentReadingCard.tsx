import Link from "next/link";
import type { CurrentReading } from "@/lib/chapters";
import { BookCover } from "./BookCover";
import { QuickNote } from "./QuickNote";

export function CurrentReadingList({ items }: { items: CurrentReading[] }) {
  return (
    <div className="-mx-5 flex snap-x snap-mandatory scroll-px-5 gap-3 overflow-x-auto px-5 pb-2 md:mx-0 md:px-0">
      {items.map((item) => (
        <article key={item.bookId} className="grid w-[84vw] max-w-sm shrink-0 snap-start grid-cols-[4.25rem_minmax(0,1fr)] items-center gap-3 rounded-2xl border border-accent/20 bg-gradient-to-br from-surface to-accent/10 p-4">
          <Link href={item.href} className="self-start"><BookCover src={item.coverUrl} title={item.title} className="w-full" /></Link>
          <div className="min-w-0">
            <Link href={item.href} className="flex min-h-11 flex-col justify-center">
              <span className="line-clamp-2 break-words font-serif text-lg font-semibold leading-tight">{item.title}</span>
              <span className="mt-1 truncate text-sm text-muted">{item.authors.join(", ")}</span>
            </Link>
            <div className="my-2 flex items-center gap-2">
              <div role="progressbar" aria-label="Progression de lecture" aria-valuenow={item.percent} aria-valuemin={0} aria-valuemax={100}
                className="h-1.5 flex-1 overflow-hidden rounded-full bg-border"><div className="h-full bg-accent" style={{ width: `${item.percent}%` }} /></div>
              <span className="text-sm tabular-nums">{item.percent} %</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1">
              <QuickNote bookRef={item.bookId} currentPage={item.currentPage} chapterTotal={item.chapters.total} />
              <Link href={`${item.href}#chapitres`} className="inline-flex min-h-11 items-center text-sm text-muted">Chapitres ›</Link>
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}
