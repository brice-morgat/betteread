"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { sortItems, SORTS, SORT_LABEL, type ListSort } from "@/lib/listSort";
import { norm } from "@/lib/providers/match";
import { BookCover } from "./BookCover";

type Item = { href: string; title: string; authors: string[]; coverUrl?: string; addedAt: Date; rating: number | null };
export function LibraryGrid({ books, empty }: { books: Item[]; empty: string }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<ListSort | "rating">("added");
  const [limit, setLimit] = useState(36);
  const [list, setList] = useState(false);
  useEffect(() => {
    try { setList(localStorage.getItem("br:library:view") === "list"); } catch { /* Stockage facultatif. */ }
  }, []);
  const filter = norm(query);
  const matches = books.filter((b) => norm([b.title, ...b.authors].join(" ")).includes(filter));
  const sorted = sort === "rating" ? matches.sort((a,b) => (b.rating ?? -1) - (a.rating ?? -1)) : sortItems(matches, sort);
  if (!books.length) return <p className="text-muted">{empty}</p>;
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <input aria-label="Filtrer par titre ou auteur" placeholder="Filtrer par titre ou auteur…" type="search" value={query}
          onChange={(e) => { setQuery(e.target.value); setLimit(36); }}
          className="min-h-11 min-w-0 basis-full rounded-lg border border-border bg-surface px-3 text-base sm:max-w-xs sm:basis-auto" />
        <select aria-label="Trier les livres" value={sort} onChange={(e) => { setSort(e.target.value as typeof sort); setLimit(36); }}
          className="min-h-11 rounded-lg border border-border bg-surface px-3 text-base">
          {SORTS.map((s) => <option key={s} value={s}>{SORT_LABEL[s]}</option>)}
          <option value="rating">Ma note</option>
        </select>
        <button type="button" onClick={() => {
          setList(!list);
          try { localStorage.setItem("br:library:view", list ? "grid" : "list"); } catch { /* Stockage facultatif. */ }
        }} className="min-h-11 rounded-lg border border-border bg-surface px-3 text-sm">Vue {list ? "grille" : "liste"}</button>
      </div>
      {!sorted.length && <p role="status" className="text-muted">Aucun livre ne correspond à ce filtre.</p>}
      <ul className={list ? "divide-y divide-border" : "grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6"}>
        {sorted.slice(0,limit).map((b) => (
          <li key={b.href} className="min-w-0">
            <Link href={b.href} className={list ? "flex items-center gap-3 py-2" : "block"}>
              <BookCover src={b.coverUrl} title={b.title} className={list ? "w-12 shrink-0" : "w-full"} />
              <div className={list ? "min-w-0" : "mt-2"}>
                <p className="line-clamp-2 break-words text-sm font-medium">{b.title}</p>
                <p className="line-clamp-1 text-xs text-muted">{b.authors.join(", ")}</p>
                {b.rating !== null && <span className="text-xs text-accent">★ {b.rating.toLocaleString("fr-FR")}/5</span>}
              </div>
            </Link>
          </li>
        ))}
      </ul>
      {sorted.length > limit && <button type="button" onClick={() => setLimit(limit + 36)}
        className="mt-4 min-h-11 w-full rounded-lg border border-border">Afficher plus de livres</button>}
    </div>
  );
}
