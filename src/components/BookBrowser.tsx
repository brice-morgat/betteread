"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { ExpandableText } from "./ExpandableText";
import { Sheet } from "./Sheet";
import { BookActions } from "./BookActions";
import { BookCover } from "./BookCover";
import { GenreTags } from "./GenreTags";
import { Ratings } from "./Ratings";
import type { ListInfo } from "./useLibrary";
import type { LibraryState } from "@/lib/library";
import type { MergedBook } from "@/lib/providers/types";

export interface CoverItem {
  id: string;
  originalId?: string;
  title: string;
  authors: string[];
  coverUrl?: string;
}

export interface Section {
  title: string;
  items: CoverItem[];
  layout?: "row" | "grid";
}

const PanelContext = createContext<(item: CoverItem) => void>(() => {});

/** Fournit l'ouverture du panneau d'aperçu à toutes les rangées de la page. */
export function BookPanelProvider({ children }: { children: React.ReactNode }) {
  const [selected, setSelected] = useState<CoverItem | null>(null);
  const close = useCallback(() => setSelected(null), []);
  return (
    <PanelContext.Provider value={setSelected}>
      {children}
      {selected && <BookPanel key={selected.id} item={selected} onClose={close} />}
    </PanelContext.Provider>
  );
}

export function CoverSection({ title, items, layout = "row" }: Section) {
  const open = useContext(PanelContext);
  const [expanded, setExpanded] = useState(false);
  const grid = expanded || layout === "grid";
  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="min-w-0 text-balance font-serif text-xl font-semibold">{title}</h2>
        {layout === "row" && items.length > 12 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
          className="min-h-11 shrink-0 rounded-full px-3 text-sm text-accent">{expanded ? "Réduire" : "Tout voir"}</button>}
      </div>
      <div
        className={
          grid
            ? "grid grid-cols-3 gap-4 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6"
            : "-mx-5 flex snap-x snap-mandatory scroll-px-5 items-start gap-3 overflow-x-auto overscroll-x-contain px-5 pb-3"
        }
      >
        {items.map((b) => (
          <button
            key={b.id}
            onClick={() => open(b)}
            className={`group min-w-0 self-start text-left ${grid ? "" : "w-[30vw] min-w-28 max-w-36 shrink-0 snap-start"}`}
          >
            <BookCover
              src={b.coverUrl}
              title={b.title}
              className="w-full transition group-hover:-translate-y-1 group-hover:shadow-lg"
            />
            <p className="mt-2 line-clamp-2 text-sm font-medium">{b.title}</p>
            <p className="line-clamp-1 text-xs text-muted">{b.authors[0]}</p>
          </button>
        ))}
      </div>
    </section>
  );
}

/** Variante simple: plusieurs sections déjà chargées. */
export function BookBrowser({ sections }: { sections: Section[] }) {
  return (
    <BookPanelProvider>
      <div className="space-y-10">
        {sections.map((s) => (
          <CoverSection key={s.title} {...s} />
        ))}
      </div>
    </BookPanelProvider>
  );
}

type Detail = MergedBook & { library: LibraryState | null; lists: ListInfo[] };

function BookPanel({ item, onClose }: { item: CoverItem; onClose: () => void }) {
  const [book, setBook] = useState<Detail | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/books/${item.id}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((b: Detail) => !cancelled && setBook(b))
      .catch(() => !cancelled && setFailed(true));
    return () => { cancelled = true; };
  }, [item.id]);

  const detailId = book?.id ?? item.id;

  return (
    <Sheet open onClose={onClose} title={item.title} placement="side" hideTitle footer={
      <Link href={`/book/${detailId}`} className="flex min-h-12 items-center justify-center rounded-xl bg-accent px-4 font-medium text-accent-foreground">Voir la fiche</Link>
    }>
        <div className="flex items-start gap-4">
          <BookCover src={book?.coverUrl ?? item.coverUrl} title={item.title} className="w-28 shrink-0 sm:w-36" />
          <div className="min-w-0 flex-1">
            <h3 className="break-words font-serif text-2xl font-semibold">{item.title}</h3>
            <p className="text-muted">{(book?.authors ?? item.authors).join(", ")}</p>
            {book && (
              <p className="mt-1 text-xs text-muted">
                {[book.publishedYear, book.pageCount && `${book.pageCount} pages`].filter(Boolean).join(" · ")}
              </p>
            )}
            <div className="mt-3">
              {book ? <Ratings ratings={book.ratings} /> : !failed && <p className="text-sm text-muted">Chargement…</p>}
            </div>
          </div>
        </div>
        {book && <GenreTags genres={book.genres} />}
        <div className="mt-4 text-sm leading-relaxed">
          {book?.description ? (
            <ExpandableText text={book.description} />
          ) : failed ? (
            <p className="text-muted">Détails indisponibles pour le moment.</p>
          ) : book ? (
            <p className="text-muted">Aucun résumé disponible.</p>
          ) : null}
        </div>
        {book?.library && (
          <div className="mt-5">
            <BookActions bookRef={book.id} initial={book.library} initialLists={book.lists} />
          </div>
        )}
        <div className="mt-4">
          {item.originalId && item.originalId !== detailId && (
            <Link href={`/book/${encodeURIComponent(item.originalId)}`} className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 text-sm">
              Voir l’édition originale
            </Link>
          )}
        </div>
    </Sheet>
  );
}
