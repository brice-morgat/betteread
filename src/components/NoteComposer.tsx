"use client";

import { MessageField } from "./MessageField";
import { useState } from "react";
import { saveNote } from "@/lib/offlineClient";
import type { NoteDTO } from "@/lib/schemas";

/** Saisie rapide d'une note de lecture (page + citation). Fonctionne hors ligne. */
export function NoteComposer({
  bookRef,
  defaultPage,
  onSaved,
  autoFocus,
  chapter,
  chapterTotal,
}: {
  bookRef: string;
  defaultPage?: number | null;
  onSaved: (notes: NoteDTO[] | null) => void;
  autoFocus?: boolean;
  /** Chapitre fixé (panneau de chapitre): le champ «Chapitre» n'est alors pas proposé. */
  chapter?: number | null;
  /** Nombre de chapitres connu: propose un champ «Chapitre» facultatif quand `chapter` n'est pas fixé. */
  chapterTotal?: number | null;
}) {
  const [content, setContent] = useState("");
  const [chapterField, setChapterField] = useState("");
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
      chapter: chapter ?? (chapterField.trim() === "" ? null : Number(chapterField)),
    });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setContent("");
    setIsQuote(false);
    setChapterField("");
    if (res.queued) {
      setMessage("Note enregistrée sur cet appareil, elle sera envoyée dès que possible.");
      onSaved(null);
    } else {
      onSaved(res.data);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <MessageField
        value={content}
        onValue={setContent}
        rows={3}
        maxLength={5000}
        autoFocus={autoFocus}
        placeholder={isQuote ? "Recopiez la citation…" : "Une idée, une réaction, un passage marquant…"}
        aria-label="Contenu de la note"
        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-base outline-none focus:border-accent"
      />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2 text-muted">
          Page
          <input
            type="number"
            min={0}
            value={page}
            onChange={(e) => setPage(e.target.value)}
            inputMode="numeric"
            className="min-h-11 w-20 rounded-md border border-border bg-surface px-2 py-1 text-base text-foreground"
          />
        </label>
        {chapter == null && chapterTotal != null && (
          <label className="flex items-center gap-2 text-muted">
            Chapitre
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={chapterTotal}
              value={chapterField}
              onChange={(e) => setChapterField(e.target.value)}
              className="min-h-11 w-16 rounded-md border border-border bg-surface px-2 py-1 text-base text-foreground"
            />
          </label>
        )}
        <label className="flex min-h-11 items-center gap-2 text-muted">
          <input type="checkbox" checked={isQuote} onChange={(e) => setIsQuote(e.target.checked)} />
          Citation
        </label>
        <button
          disabled={busy || !content.trim()}
          className="ml-auto min-h-11 rounded-lg bg-accent px-4 py-1.5 font-medium text-accent-foreground disabled:opacity-50"
        >
          Ajouter la note
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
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
