"use client";

import { useEffect, useRef, useState } from "react";
import type { LibraryState } from "@/lib/library";

/** Curseur de progression: enregistre après une courte pause, sans bouton «valider». */
export function ProgressControl({
  state,
  onSave,
  onFinish,
}: {
  state: LibraryState;
  onSave: (v: { currentPage?: number; percent?: number }) => void;
  onFinish: () => void;
}) {
  const pageCount = state.pageCount;
  const [percent, setPercent] = useState(state.progress?.percent ?? 0);
  const [page, setPage] = useState(state.progress?.currentPage ?? 0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Resynchronise si le serveur renvoie une valeur différente (autre onglet, terminé…).
  useEffect(() => {
    setPercent(state.progress?.percent ?? 0);
    setPage(state.progress?.currentPage ?? 0);
  }, [state.progress?.percent, state.progress?.currentPage]);

  function schedule(v: { currentPage?: number; percent?: number }) {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => onSave(v), 500);
  }

  function onPercent(p: number) {
    setPercent(p);
    if (pageCount) setPage(Math.round((p / 100) * pageCount));
    schedule({ percent: p });
  }

  function onPage(n: number) {
    const v = Math.max(0, pageCount ? Math.min(n, pageCount) : n);
    setPage(v);
    if (pageCount) setPercent(Math.round((v / pageCount) * 100));
    schedule({ currentPage: v });
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <input
          type="range"
          min={0}
          max={100}
          value={percent}
          onChange={(e) => onPercent(Number(e.target.value))}
          aria-label="Progression de lecture en pourcentage"
          className="h-2 flex-1 cursor-pointer accent-accent"
        />
        <span className="w-10 text-right text-sm tabular-nums">{percent}%</span>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {pageCount ? (
          <label className="flex items-center gap-2 text-muted">
            Page
            <input
              type="number"
              min={0}
              max={pageCount}
              value={page}
              onChange={(e) => onPage(Number(e.target.value))}
              inputMode="numeric"
              className="min-h-11 w-20 rounded-md border border-border bg-surface px-2 py-1 text-base text-foreground"
            />
            / {pageCount}
          </label>
        ) : (
          <span className="text-muted">Nombre de pages inconnu: progression en %.</span>
        )}
        <button
          onClick={onFinish}
          className="ml-auto min-h-11 rounded-md border border-border px-4 py-1 hover:border-accent hover:text-accent"
        >
          Terminé ✓
        </button>
      </div>
    </div>
  );
}
