"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { chapterTitle, isLocked, visibleReadCount, type ChapterStateDTO } from "@/lib/chaptersCore";
import { requestGoodreadsSync } from "@/lib/goodreadsPopup";
import type { Status } from "@/lib/library";
import type { NoteDTO } from "@/lib/schemas";
import { Sheet } from "./Sheet";
import { ChapterPanel } from "./ChapterPanel";
import { ChapterSetup } from "./ChapterSetup";
import { ChapterSquare } from "./ChapterSquare";
import { useChapters } from "./useChapters";

/**
 * «Tous les chapitres»: grille de carrés numérotés (1, 2 puis à la ligne 3, 4…). Lu: texte normal avec coche; non lu: gras.
 * Toucher un carré ouvre le panneau du chapitre sous la grille. Pastille ronde = messages non lus (social, plus tard).
 */
export function ChapterList({
  bookRef,
  initial,
  notes,
  status,
  currentPage,
  unread,
}: {
  bookRef: string;
  initial: ChapterStateDTO;
  notes: NoteDTO[];
  status: Status | null;
  currentPage?: number | null;
  /** Messages non lus par chapitre (discussions des amis; chapitres lus seulement). */
  unread?: Record<number, number>;
}) {
  const router = useRouter();
  const { state, view, message, error, busy, setRead, readBefore, saveEdit, refresh } = useChapters(bookRef, initial);
  const [selected, setSelected] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [finishError, setFinishError] = useState<string | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const total = state.total;

  // Ancre `#chapitre-N` (liens des notifications): ouvre le panneau du chapitre N s'il n'est pas verrouillé.
  const readKey = [...view.read].join(",");
  useEffect(() => {
    const openFromHash = () => {
      const m = /^#chapitre-(\d+)$/.exec(window.location.hash);
      const c = m ? Number(m[1]) : 0;
      if (total === null || c < 1 || c > total || isLocked(readKey ? readKey.split(",").map(Number) : [], total, c)) return;
      container.current?.querySelector<HTMLElement>(`[data-chapter="${c}"]`)?.scrollIntoView({ block: "center" });
      setSelected(c);
      // Ancre consommée: un changement ultérieur (chapitre marqué lu) ne rouvre pas le panneau.
      history.replaceState(history.state, "", window.location.pathname + window.location.search);
    };
    openFromHash();
    window.addEventListener("hashchange", openFromHash);
    return () => window.removeEventListener("hashchange", openFromHash);
  }, [total, readKey]);

  if (total === null) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted">
          Listez les chapitres de votre exemplaire (titres facultatifs) pour suivre votre lecture chapitre par chapitre.
        </p>
        <ChapterSetup total={null} titles={[]} read={state.read} noteCounts={state.noteCounts} onSave={saveEdit} />
      </div>
    );
  }

  const readCount = visibleReadCount([...view.read], total);
  const allRead = readCount === total;
  const chapters = Array.from({ length: total }, (_, i) => i + 1);

  const close = () => {
    const was = selected;
    setSelected(null);
    if (was !== null) {
      requestAnimationFrame(() =>
        container.current?.querySelector<HTMLButtonElement>(`[data-chapter="${was}"]`)?.focus(),
      );
    }
  };

  /** Un chapitre à venir: ouvert seulement si l'utilisateur confirme avoir lu les précédents. */
  async function unlock(c: number) {
    const missing = Array.from({ length: c - 1 }, (_, i) => i + 1).filter((n) => !view.read.has(n));
    if (missing.length === 0) return setSelected(c);
    const range = missing.length === 1 ? `le chapitre ${missing[0]}` : `les chapitres ${missing[0]} à ${missing[missing.length - 1]}`;
    if (!window.confirm(`Confirmez-vous avoir lu ${range} ? Ils seront marqués comme lus.`)) return;
    if (await readBefore(c)) setSelected(c);
  }

  async function finishBook() {
    setFinishError(null);
    try {
      const res = await fetch("/api/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "status", ref: bookRef, status: "read" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Erreur");
      if (json.sync?.queued) requestGoodreadsSync(json.sync.url);
      router.refresh();
    } catch (e) {
      setFinishError(e instanceof Error ? e.message : "Erreur");
    }
  }

  const beyond = notes
    .filter((n) => n.chapter !== null && n.chapter > total)
    .sort((a, b) => (a.chapter ?? 0) - (b.chapter ?? 0));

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
      <div role="group" aria-label="Chapitres" className="grid grid-cols-[repeat(auto-fill,44px)] gap-2">
        {chapters.map((c) => (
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
            onClick={() => (isLocked([...view.read], total, c) ? unlock(c) : selected === c ? close() : setSelected(c))}
          />
        ))}
      </div>

      {selected !== null && selected <= total && !isLocked([...view.read], total, selected) && (
        <Sheet open onClose={close} title={chapterTitle(state.titles, selected)} placement="side" hideTitle>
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
          onNext={(n) => setSelected(n)}
          onNotesChange={refresh}
          unread={unread?.[selected] ?? 0}
        />
        </Sheet>
      )}

      <p role="status" className="text-sm text-muted empty:hidden">
        {message}
      </p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      {status === "reading" && allRead && (
        <div className="rounded-xl border border-accent p-3 text-sm">
          <p>Tous les chapitres sont lus. Marquer le livre comme terminé ?</p>
          <button
            type="button"
            onClick={finishBook}
            className="mt-2 min-h-11 rounded-lg bg-accent px-4 font-medium text-accent-foreground"
          >
            Marquer comme terminé
          </button>
          {finishError && (
            <p role="alert" className="mt-2 text-danger">
              {finishError}
            </p>
          )}
        </div>
      )}

      {beyond.length > 0 && (
        <div className="space-y-2 rounded-xl border border-dashed border-border p-3 text-sm">
          <p className="font-medium">Au-delà du chapitre {total}</p>
          <p className="text-xs text-muted">Conservées: elles réapparaissent si vous augmentez le nombre de chapitres.</p>
          <ul className="space-y-2">
            {beyond.map((n) => (
              <li key={n.id} className={n.isQuote ? "border-l-2 border-accent pl-3 italic" : ""}>
                <span className="not-italic text-muted">ch. {n.chapter} · </span>
                <span className="whitespace-pre-line">{n.content}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {editing ? (
        <div className="rounded-xl border border-border bg-surface p-3">
          <ChapterSetup
            total={total}
            titles={state.titles}
            read={state.read}
            noteCounts={state.noteCounts}
            onSave={saveEdit}
            onCancel={() => setEditing(false)}
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="min-h-11 rounded-lg border border-border px-4 text-sm text-muted hover:border-accent hover:text-foreground"
        >
          Modifier les chapitres
        </button>
      )}
    </div>
  );
}
