"use client";

import { useEffect, useRef, useState } from "react";
import { progressStep } from "@/lib/progressStep";
import { useVisualViewport } from "@/lib/useVisualViewport";
import { QuickNote } from "./QuickNote";
import { Sheet } from "./Sheet";
import type { LibraryState } from "@/lib/library";

/** Curseur de progression: enregistre après une courte pause, sans bouton «valider». */
export function ProgressControl({
  state,
  onSave,
  onFinish,
  bookRef,
  chapterTotal,
}: {
  state: LibraryState;
  onSave: (v: { currentPage?: number; percent?: number }) => void;
  onFinish: () => void;
  bookRef?: string;
  chapterTotal?: number | null;
}) {
  const pageCount = state.pageCount;
  const [percent, setPercent] = useState(state.progress?.percent ?? 0);
  const [page, setPage] = useState(state.progress?.currentPage ?? 0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const block = useRef<HTMLDivElement>(null);
  const [scrolledPast, setScrolledPast] = useState(false);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const { keyboardOpen } = useVisualViewport();
  useEffect(() => {
    if (!bookRef || !block.current) return;
    const observer = new IntersectionObserver(([entry]) => setScrolledPast(entry.boundingClientRect.bottom < 0));
    observer.observe(block.current);
      return () => observer.disconnect();
  }, [bookRef]);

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

  const current = pageCount ? page : percent;
  const maximum = pageCount || 100;
  const atBound = (step: number) => step < 0 ? current <= 0 : current >= maximum;
  const stepLabel = (step: number) => `${step < 0 ? "Reculer" : "Avancer"} de ${Math.abs(step)} ${pageCount ? (Math.abs(step) === 1 ? "page" : "pages") : "%"}`;
  function move(step: number) {
    const value = progressStep(current, step, maximum);
    if (pageCount) onPage(value);
    else onPercent(value);
  }

  return (
    <div ref={block} className="space-y-2">
      <div className="flex items-center gap-3">
        <input
          type="range"
          min={0}
          max={100}
          value={percent}
          onChange={(e) => onPercent(Number(e.target.value))}
          aria-label="Progression de lecture en pourcentage"
          className="h-11 min-w-0 flex-1 cursor-pointer touch-pan-y accent-accent"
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
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {[-10, -1, 1, 10].map((step) => (
          <button type="button" key={step} onClick={() => move(step)} disabled={atBound(step)}
            aria-label={stepLabel(step)} className="h-11 min-w-11 rounded-lg border border-border px-2 text-sm tabular-nums active:bg-accent/10 disabled:opacity-40">
            {step > 0 ? "+" : "−"}{Math.abs(step)}
          </button>
        ))}
        <button
          onClick={() => setConfirmFinish(true)}
          className="ml-auto min-h-11 rounded-md border border-border px-4 py-1 hover:border-accent hover:text-accent"
        >
          Terminé ✓
        </button>
      </div>
      <Sheet open={confirmFinish} onClose={() => setConfirmFinish(false)} title="Terminer ce livre ?">
        <p className="mb-4 text-muted">Le livre rejoindra vos lectures terminées. Vous pourrez ensuite rédiger votre avis.</p>
        <button type="button" onClick={() => { clearTimeout(timer.current); setConfirmFinish(false); onFinish(); }}
          className="min-h-11 w-full rounded-lg bg-accent px-4 font-medium text-accent-foreground">Marquer comme lu</button>
      </Sheet>
      {bookRef && (
        <div className={scrolledPast && !keyboardOpen ? "fixed inset-x-0 bottom-[calc(3.5rem+var(--safe-b))] z-20 flex items-center justify-between gap-1 border-y border-border bg-surface px-[max(1rem,var(--safe-l))] py-1 shadow-sm md:static md:border-0 md:bg-transparent md:p-0 md:shadow-none" : "flex items-center justify-end"}>
          {scrolledPast && !keyboardOpen && <>
            <span className="min-w-0 text-sm font-medium tabular-nums md:hidden">{pageCount ? `p. ${page}` : `${percent} %`}</span>
            <div className="flex gap-1 md:hidden">{[-1, 1].map((step) => (
              <button type="button" key={step} aria-label={stepLabel(step)} disabled={atBound(step)} onClick={() => move(step)}
                className="h-11 w-11 rounded-lg border border-border disabled:opacity-40">{step < 0 ? "−" : "+"}</button>
            ))}</div>
          </>}
          <QuickNote bookRef={bookRef} currentPage={page} chapterTotal={chapterTotal} />
        </div>
      )}
    </div>
  );
}
