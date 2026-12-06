"use client";

import { SpoilerText } from "./SpoilerText";
import { useCallback, useEffect, useState } from "react";
import { pendingItems, QUEUE_EVENT } from "@/lib/offlineClient";
import type { NoteDTO } from "@/lib/schemas";
import { NoteComposer } from "./NoteComposer";

const fmt = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });

interface Pending {
  id: string;
  content: string;
  page: number | null;
  isQuote: boolean;
  chapter: number | null;
}

/** Journal de lecture d'un livre: liste, ajout, modification, suppression. */
export function NotesPanel({
  bookRef,
  initialNotes,
  currentPage,
  chapter,
  chapterTotal,
  onChange,
}: {
  bookRef: string;
  initialNotes: NoteDTO[];
  currentPage?: number | null;
  /** Limite le panneau aux notes de ce chapitre (et fixe le chapitre des nouvelles notes). */
  chapter?: number;
  /** Nombre de chapitres connu: le formulaire propose alors un champ «Chapitre». */
  chapterTotal?: number | null;
  /** Une note a été ajoutée, modifiée ou supprimée (ex. rafraîchir les points des carrés). */
  onChange?: () => void;
}) {
  const [allNotes, setNotes] = useState(initialNotes);
  const notes = chapter === undefined ? allNotes : allNotes.filter((n) => n.chapter === chapter);
  const [pending, setPending] = useState<Pending[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Le serveur peut renvoyer une liste plus récente (après synchro): on la reprend.
  useEffect(() => setNotes(initialNotes), [initialNotes]);

  const loadPending = useCallback(async () => {
    const items = await pendingItems();
    setPending(
      items
        .filter((i) => i.kind === "note" && i.ref === bookRef)
        .map((i) => ({
          id: i.id,
          content: String(i.payload.content ?? ""),
          page: (i.payload.page as number | null) ?? null,
          isQuote: Boolean(i.payload.isQuote),
          chapter: typeof i.payload.chapter === "number" ? i.payload.chapter : null,
        }))
        .filter((p) => chapter === undefined || p.chapter === chapter),
    );
  }, [bookRef, chapter]);

  useEffect(() => {
    loadPending();
    window.addEventListener(QUEUE_EVENT, loadPending);
    return () => window.removeEventListener(QUEUE_EVENT, loadPending);
  }, [loadPending]);

  async function mutate(url: string, init: RequestInit) {
    setError(null);
    try {
      const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Erreur");
      setNotes(json.notes);
      onChange?.();
    } catch (e) {
      setError(
        navigator.onLine
          ? e instanceof Error
            ? e.message
            : "Erreur"
          : "Modification impossible hors ligne: reconnectez-vous pour modifier ou supprimer une note.",
      );
    }
  }

  return (
    <div className="space-y-5">
      <NoteComposer
        bookRef={bookRef}
        defaultPage={currentPage}
        chapter={chapter}
        chapterTotal={chapterTotal}
        onSaved={(list) => {
          if (list) setNotes(list);
          loadPending();
          onChange?.();
        }}
      />

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      <ul className="space-y-3">
        {pending.map((n) => (
          <li key={n.id} className="rounded-lg border border-dashed border-border p-3 text-sm">
            <p className="mb-1 text-xs text-muted">
              En attente de synchronisation{chapter === undefined && n.chapter !== null && ` · ch. ${n.chapter}`}
            </p>
            <p className={`whitespace-pre-line ${n.isQuote ? "border-l-2 border-accent pl-3 italic" : ""}`}><SpoilerText text={n.content}/></p>
          </li>
        ))}
        {notes.map((n) => (
          <li key={n.id} className="rounded-lg border border-border bg-surface p-3 text-sm">
            <div className="mb-1 flex items-center gap-2 text-xs text-muted">
              <span>{fmt(n.createdAt)}</span>
              {n.chapter !== null && chapter === undefined && <span>· ch. {n.chapter}</span>}
              {n.page !== null && <span>· p. {n.page}</span>}
              {n.isQuote && <span className="rounded-full bg-accent/10 px-2 text-accent">citation</span>}
              <span className="ml-auto flex gap-1">
                <button
                  onClick={() => {
                    setEditing(n.id);
                    setDraft(n.content);
                  }}
                  className="inline-flex min-h-11 items-center px-3 hover:text-foreground"
                >
                  Modifier
                </button>
                <button
                  onClick={() => confirm("Supprimer cette note ?") && mutate(`/api/notes/${n.id}`, { method: "DELETE" })}
                  className="inline-flex min-h-11 items-center px-3 hover:text-danger"
                >
                  Supprimer
                </button>
              </span>
            </div>
            {editing === n.id ? (
              <div className="space-y-2">
                <textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  rows={3}
                  aria-label="Modifier la note"
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-base"
                />
                <div className="flex gap-2">
                  <button
                    onClick={async () => {
                      await mutate(`/api/notes/${n.id}`, { method: "PATCH", body: JSON.stringify({ content: draft }) });
                      setEditing(null);
                    }}
                    disabled={!draft.trim()}
                    className="min-h-11 rounded-md bg-accent px-4 py-1 text-accent-foreground disabled:opacity-50"
                  >
                    Enregistrer
                  </button>
                  <button onClick={() => setEditing(null)} className="min-h-11 rounded-md border border-border px-4 py-1">
                    Annuler
                  </button>
                </div>
              </div>
            ) : (
              <p className={`whitespace-pre-line ${n.isQuote ? "border-l-2 border-accent pl-3 italic" : ""}`}><SpoilerText text={n.content}/></p>
            )}
          </li>
        ))}
      </ul>
      {notes.length === 0 && pending.length === 0 && (
        <p className="text-sm text-muted">
          {chapter === undefined
            ? "Aucune note pour ce livre. Elles serviront de base à votre avis final."
            : "Aucune note pour ce chapitre."}
        </p>
      )}
    </div>
  );
}
