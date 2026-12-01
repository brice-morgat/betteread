"use client";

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
}

/** Journal de lecture d'un livre: liste, ajout, modification, suppression. */
export function NotesPanel({
  bookRef,
  initialNotes,
  currentPage,
}: {
  bookRef: string;
  initialNotes: NoteDTO[];
  currentPage?: number | null;
}) {
  const [notes, setNotes] = useState(initialNotes);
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
        })),
    );
  }, [bookRef]);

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
        onSaved={(list) => {
          if (list) setNotes(list);
          loadPending();
        }}
      />

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      <ul className="space-y-3">
        {pending.map((n) => (
          <li key={n.id} className="rounded-lg border border-dashed border-border p-3 text-sm">
            <p className="mb-1 text-xs text-muted">En attente de synchronisation</p>
            <p className={`whitespace-pre-line ${n.isQuote ? "border-l-2 border-accent pl-3 italic" : ""}`}>{n.content}</p>
          </li>
        ))}
        {notes.map((n) => (
          <li key={n.id} className="rounded-lg border border-border bg-surface p-3 text-sm">
            <div className="mb-1 flex items-center gap-2 text-xs text-muted">
              <span>{fmt(n.createdAt)}</span>
              {n.page !== null && <span>· p. {n.page}</span>}
              {n.isQuote && <span className="rounded-full bg-accent/10 px-2 text-accent">citation</span>}
              <span className="ml-auto flex gap-3">
                <button
                  onClick={() => {
                    setEditing(n.id);
                    setDraft(n.content);
                  }}
                  className="hover:text-foreground"
                >
                  Modifier
                </button>
                <button
                  onClick={() => confirm("Supprimer cette note ?") && mutate(`/api/notes/${n.id}`, { method: "DELETE" })}
                  className="hover:text-red-600"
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
                  className="w-full rounded-md border border-border bg-background px-2 py-1"
                />
                <div className="flex gap-2">
                  <button
                    onClick={async () => {
                      await mutate(`/api/notes/${n.id}`, { method: "PATCH", body: JSON.stringify({ content: draft }) });
                      setEditing(null);
                    }}
                    disabled={!draft.trim()}
                    className="rounded-md bg-accent px-3 py-1 text-accent-foreground disabled:opacity-50"
                  >
                    Enregistrer
                  </button>
                  <button onClick={() => setEditing(null)} className="rounded-md border border-border px-3 py-1">
                    Annuler
                  </button>
                </div>
              </div>
            ) : (
              <p className={`whitespace-pre-line ${n.isQuote ? "border-l-2 border-accent pl-3 italic" : ""}`}>{n.content}</p>
            )}
          </li>
        ))}
      </ul>
      {notes.length === 0 && pending.length === 0 && (
        <p className="text-sm text-muted">Aucune note pour ce livre. Elles serviront de base à votre avis final.</p>
      )}
    </div>
  );
}
