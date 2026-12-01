"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { BookActions } from "./BookActions";
import { BookCover } from "./BookCover";
import { Ratings } from "./Ratings";
import type { ListInfo } from "./useLibrary";
import type { LibraryState } from "@/lib/library";
import type { MergedBook } from "@/lib/providers/types";

export interface CoverItem {
  id: string;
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
  return (
    <section>
      <h2 className="mb-3 font-serif text-xl font-semibold">{title}</h2>
      <div
        className={
          layout === "grid"
            ? "grid grid-cols-3 gap-4 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6"
            : "-mx-5 flex snap-x gap-4 overflow-x-auto px-5 pb-3"
        }
      >
        {items.map((b) => (
          <button
            key={b.id}
            onClick={() => open(b)}
            className={`group text-left ${layout === "grid" ? "" : "w-32 shrink-0 snap-start sm:w-40"}`}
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
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      cancelled = true;
      window.removeEventListener("keydown", onKey);
    };
  }, [item.id, onClose]);

  const detailId = book?.id ?? item.id;

  return (
    <div className="fixed inset-0 z-20 flex items-end justify-center bg-black/50 md:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={item.title}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[88dvh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-surface p-5 md:rounded-2xl"
      >
        <div className="flex gap-4">
          <BookCover src={book?.coverUrl ?? item.coverUrl} title={item.title} className="w-28 shrink-0 sm:w-36" />
          <div className="min-w-0 flex-1">
            <h3 className="font-serif text-2xl font-semibold">{item.title}</h3>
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
        <div className="mt-4 text-sm leading-relaxed">
          {book?.description ? (
            <p className="line-clamp-[8] whitespace-pre-line">{book.description}</p>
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
        <div className="mt-5 flex gap-3">
          <Link
            href={`/book/${detailId}`}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground"
          >
            Voir la fiche
          </Link>
          <button onClick={onClose} className="rounded-lg border border-border px-4 py-2 text-sm">
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
}
