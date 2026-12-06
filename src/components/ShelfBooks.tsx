"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookCover } from "./BookCover";
import { postLibrary } from "./ListsManager";
import { UNDO_WINDOW_MS } from "@/lib/listSort";

export interface ShelfBook {
  id: string;
  title: string;
  authors: string[];
  coverUrl?: string;
  href: string;
  status: "to-read" | "reading" | "read" | null;
}

const STATUS_LABEL = { "to-read": "À lire", reading: "En cours", read: "Lu" } as const;

/** Grille de couvertures d'une liste, avec retrait d'un livre (annulable pendant quelques secondes). */
export function ShelfBooks({ shelfId, shelfName, books }: { shelfId: string; shelfName: string; books: ShelfBook[] }) {
  const router = useRouter();
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [undo, setUndo] = useState<{ id: string; title: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  async function remove(b: ShelfBook) {
    setError(null);
    const err = await postLibrary({ action: "list-remove", ref: b.id, shelfId });
    if (err) return setError(err);
    setHidden((h) => new Set(h).add(b.id));
    setUndo({ id: b.id, title: b.title });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setUndo(null);
      router.refresh();
    }, UNDO_WINDOW_MS);
  }

  async function cancel() {
    if (!undo) return;
    if (timer.current) clearTimeout(timer.current);
    const err = await postLibrary({ action: "list-add", ref: undo.id, shelfId });
    if (err) return setError(err);
    setHidden((h) => {
      const next = new Set(h);
      next.delete(undo.id);
      return next;
    });
    setUndo(null);
    router.refresh();
  }

  const visible = books.filter((b) => !hidden.has(b.id));

  return (
    <div>
      <div role="status" aria-live="polite" className="min-h-0">
        {undo && (
          <p className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface px-3 text-sm">
            <span className="py-2">« {undo.title} » retiré de la liste.</span>
            <button type="button" onClick={cancel} className="min-h-11 px-2 font-medium text-accent underline-offset-2 hover:underline">
              Annuler
            </button>
          </p>
        )}
        {error && <p role="alert" className="mb-3 text-sm text-danger">{error}</p>}
      </div>
      {visible.length === 0 ? (
        <p className="text-muted">
          Cette liste est vide. Ajoutez des livres depuis une fiche ou depuis{" "}
          <Link href="/" className="text-accent underline">Découvrir</Link>.
        </p>
      ) : (
        <ul className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
          {visible.map((b) => (
            <li key={b.id} className="flex min-w-0 flex-col">
              <Link href={b.href} className="group block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                <BookCover src={b.coverUrl} title={b.title} className="w-full transition group-hover:-translate-y-1 group-hover:shadow-lg" />
                <p className="mt-2 line-clamp-2 text-sm font-medium">{b.title}</p>
                {b.authors[0] && <p className="line-clamp-1 text-xs text-muted">{b.authors[0]}</p>}
              </Link>
              {b.status && (
                <p className="mt-1 text-xs text-muted">
                  <span className="rounded border border-border px-1.5 py-0.5">{STATUS_LABEL[b.status]}</span>
                </p>
              )}
              <button
                type="button"
                onClick={() => remove(b)}
                aria-label={`Retirer ${b.title} de la liste ${shelfName}`}
                className="mt-1 inline-flex min-h-11 items-center self-start rounded-lg px-1 text-xs text-muted hover:text-danger"
              >
                Retirer de la liste
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
