"use client";

import { MessageField } from "./MessageField";
import { useEffect, useState } from "react";
import { currentUser, saveReview } from "@/lib/offlineClient";
import type { NoteDTO, ReviewDTO } from "@/lib/schemas";
import type { CondenseInput } from "@/lib/condense";
import type { ShareState } from "@/lib/social/reviews";
import { CondenseSheet } from "./CondenseSheet";
import { SharedReviewShare } from "./SharedReviewShare";

const draftKey = (ref: string) => `br:draft:review:${currentUser()}:${ref}`;
const legacyKey = (ref: string) => `br:draft:review:${ref}`;

type Draft = { rating: number | null; content: string };

/** Avis final: note sur 5 + texte. Brouillon conservé automatiquement sur l'appareil. */
export function ReviewEditor({
  bookRef,
  initial,
  notes,
  goodreadsUrl,
  share = null,
  condense = null,
}: {
  bookRef: string;
  initial: ReviewDTO | null;
  notes: NoteDTO[];
  goodreadsUrl: string;
  /** Bloc « Partage » (lot 2); absent: pas de partage proposé. */
  share?: ShareState | null;
  /** Matériaux du condensé de fin de livre (lot 5); absent: pas de bouton « Préparer mon avis ». */
  condense?: CondenseInput | null;
}) {
  const [condenseOpen, setCondenseOpen] = useState(false);
  const [rating, setRating] = useState<number | null>(initial?.rating ?? null);
  const [content, setContent] = useState(initial?.content ?? "");
  const [status, setStatus] = useState<"idle" | "saved" | "queued" | "draft">("idle");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<"ok" | "error" | null>(null);

  // Secours sans synchro: le texte part dans le presse-papiers, il reste à le coller sur Goodreads.
  const copy = (text: string) =>
    navigator.clipboard?.writeText(text).then(
      () => setCopied("ok"),
      () => setCopied("error"),
    ) ?? setCopied("error");

  // Reprend un brouillon local non enregistré (fermeture accidentelle, hors ligne…).
  useEffect(() => {
    try {
      // Brouillon écrit avant le rattachement aux comptes: repris une fois.
      const legacy = localStorage.getItem(legacyKey(bookRef));
      if (legacy) {
        localStorage.setItem(draftKey(bookRef), legacy);
        localStorage.removeItem(legacyKey(bookRef));
      }
      const raw = localStorage.getItem(draftKey(bookRef));
      if (raw) {
        const d = JSON.parse(raw) as Draft;
        setRating(d.rating);
        setContent(d.content);
        setStatus("draft");
      }
    } catch {
      /* brouillon illisible: ignoré */
    }
  }, [bookRef]);

  // Valeurs changées côté serveur (synchro Goodreads): reprises, sauf si un brouillon est en cours.
  useEffect(() => {
    try {
      if (localStorage.getItem(draftKey(bookRef))) return;
    } catch {
      return;
    }
    setRating(initial?.rating ?? null);
    setContent(initial?.content ?? "");
  }, [bookRef, initial?.rating, initial?.content]);

  function update(next: Draft) {
    setRating(next.rating);
    setContent(next.content);
    setStatus("draft");
    try {
      localStorage.setItem(draftKey(bookRef), JSON.stringify(next));
    } catch {
      /* stockage plein ou désactivé */
    }
  }

  function notesText() {
    return [...notes]
      .reverse() // ordre chronologique de lecture
      .map((n) => `${n.isQuote ? "« " + n.content + " »" : n.content}${n.page !== null ? ` (p. ${n.page})` : ""}`)
      .join("\n\n");
  }

  /** Ajoute à la suite du texte actuel: jamais d'écrasement. */
  function append(text: string) {
    update({ rating, content: content ? `${content}\n\n${text}` : text });
  }

  function insertNotes() {
    append(notesText());
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await saveReview({ ref: bookRef, rating, content });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    try {
      localStorage.removeItem(draftKey(bookRef));
    } catch {
      /* ignoré */
    }
    setStatus(res.queued ? "queued" : "saved");
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div role="radiogroup" aria-label="Ma note sur 5" className="flex items-center">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating !== null && Math.round(rating) === n}
            aria-label={`${n} étoile${n > 1 ? "s" : ""}`}
            onClick={() => update({ rating: rating === n ? null : n, content })} // un clic remplace un éventuel 4,75 par un entier
            className={`flex h-11 w-11 items-center justify-center text-3xl leading-none ${rating !== null && n <= Math.round(rating) ? "text-accent" : "text-border"}`}
          >
            ★
          </button>
        ))}
        {rating && <span className="ml-2 text-sm text-muted">{rating}/5</span>}
      </div>
      <MessageField
        value={content}
        onValue={(content) => update({ rating, content })}
        rows={8}
        maxLength={20000}
        placeholder="Ce que vous avez pensé du livre…"
        aria-label="Texte de l'avis"
        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-base leading-relaxed outline-none focus:border-accent"
      />
      <div className="flex flex-wrap items-center gap-3">
        <button
          disabled={busy || (!content.trim() && rating === null && !initial)}
          className="min-h-11 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground disabled:opacity-50"
        >
          Enregistrer mon avis
        </button>
        {notes.length > 0 && (
          <button
            type="button"
            onClick={insertNotes}
            className="min-h-11 rounded-lg border border-border px-4 py-2 text-sm hover:border-accent"
          >
            Insérer mes {notes.length} note{notes.length > 1 ? "s" : ""}
          </button>
        )}
        {condense && (
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setCondenseOpen(true)}
            className="min-h-11 rounded-lg border border-border px-4 py-2 text-sm hover:border-accent"
          >
            Préparer mon avis
          </button>
        )}
        <span role="status" className="text-sm text-muted">
          {status === "saved" && "Avis enregistré."}
          {status === "queued" && "Hors ligne: avis gardé sur l'appareil, envoi au retour du réseau."}
          {status === "draft" && "Brouillon conservé sur cet appareil."}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {/* Un lien, pas window.open: jamais bloqué par le navigateur. */}
        {content.trim() && (
          <a
            href={goodreadsUrl}
            target="_blank"
            rel="noreferrer"
            onClick={() => copy(content)}
            className="rounded-lg border border-border px-3 py-1.5 hover:border-accent"
          >
            Copier mon avis et ouvrir Goodreads
          </a>
        )}
        {notes.length > 0 && (
          <a
            href={goodreadsUrl}
            target="_blank"
            rel="noreferrer"
            onClick={() => copy(notesText())}
            className="rounded-lg border border-border px-3 py-1.5 hover:border-accent"
          >
            Copier mes notes et ouvrir Goodreads
          </a>
        )}
        <span role="status" className="text-muted">
          {copied === "ok" && "Copié: collez dans Goodreads, puis enregistrez là-bas."}
          {copied === "error" && "Copie impossible: sélectionnez le texte et copiez-le à la main."}
        </span>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {share && (
        <SharedReviewShare bookRef={bookRef} initial={share} saved={status === "saved" && (!!content.trim() || rating !== null)} />
      )}
      {condense && (
        <CondenseSheet
          open={condenseOpen}
          onClose={() => setCondenseOpen(false)}
          input={condense}
          onInsert={(text) => {
            append(text);
            setCondenseOpen(false);
          }}
          onRating={(r) => update({ rating: r, content })}
        />
      )}
    </form>
  );
}
