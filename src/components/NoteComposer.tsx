"use client";

import { useState } from "react";
import { saveNote } from "@/lib/offlineClient";
import type { NoteDTO } from "@/lib/schemas";

/** Saisie rapide d'une note de lecture (page + citation). Fonctionne hors ligne. */
export function NoteComposer({
  bookRef,
  defaultPage,
  onSaved,
  autoFocus,
}: {
  bookRef: string;
  defaultPage?: number | null;
  onSaved: (notes: NoteDTO[] | null) => void;
  autoFocus?: boolean;
}) {
  const [content, setContent] = useState("");
  const [page, setPage] = useState<string>(defaultPage ? String(defaultPage) : "");
  const [isQuote, setIsQuote] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    const res = await saveNote({
      ref: bookRef,
      content,
      page: page.trim() === "" ? null : Number(page),
      isQuote,
    });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setContent("");
    setIsQuote(false);
    if (res.queued) {
      setMessage("Note enregistrée sur cet appareil, elle sera envoyée dès le retour du réseau.");
      onSaved(null);
    } else {
      onSaved(res.data);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <textarea
        value={content}
        onChange={(e) => setContent(e.target.value)}
        rows={3}
        maxLength={5000}
        autoFocus={autoFocus}
        placeholder={isQuote ? "Recopiez la citation…" : "Une idée, une réaction, un passage marquant…"}
        aria-label="Contenu de la note"
        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-accent"
      />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2 text-muted">
          Page
          <input
            type="number"
            min={0}
            value={page}
            onChange={(e) => setPage(e.target.value)}
            className="w-20 rounded-md border border-border bg-surface px-2 py-1 text-foreground"
          />
        </label>
        <label className="flex items-center gap-2 text-muted">
          <input type="checkbox" checked={isQuote} onChange={(e) => setIsQuote(e.target.checked)} />
          Citation
        </label>
        <button
          disabled={busy || !content.trim()}
          className="ml-auto rounded-lg bg-accent px-4 py-1.5 font-medium text-accent-foreground disabled:opacity-50"
        >
          Ajouter la note
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm text-muted">
          {message}
        </p>
      )}
    </form>
  );
}
