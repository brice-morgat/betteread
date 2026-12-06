"use client";

import { useState } from "react";
import type { MyChapterReview } from "@/lib/social/discussions";
import { MessageField } from "./MessageField";
import { primary, request, secondary } from "./social/client";

/** Mon avis du chapitre: brouillon privé jusqu'à « Publier aux amis ». */
export function DiscussionMine({
  bookRef,
  chapter,
  mine,
  onSaved,
}: {
  bookRef: string;
  chapter: number;
  mine: MyChapterReview | null;
  onSaved: (message: string) => void;
}) {
  const [rating, setRating] = useState<number | null>(mine?.rating ?? null);
  const [content, setContent] = useState(mine?.content ?? "");
  const [spoilerAll, setSpoilerAll] = useState(mine?.spoilerAll ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const published = mine?.visibility === "friends";
  const empty = rating === null && !content.trim();

  async function save(visibility: "private" | "friends", message: string) {
    setBusy(true);
    setError(null);
    try {
      await request("/api/discussions", "PUT", { ref: bookRef, chapter, rating, content, spoilerAll, visibility });
      onSaved(message);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm("Supprimer votre avis sur ce chapitre et ses réponses ?")) return;
    setBusy(true);
    setError(null);
    try {
      await request(`/api/discussions?ref=${encodeURIComponent(bookRef)}&chapter=${chapter}`, "DELETE");
      setRating(null);
      setContent("");
      onSaved("Avis supprimé");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={`mine-${chapter}`} className="space-y-3 rounded-xl border border-border p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 id={`mine-${chapter}`} className="font-medium">
          Mon avis du chapitre
        </h3>
        <span className="text-xs text-muted">{published ? "Publié aux amis" : mine ? "Brouillon privé" : ""}</span>
      </div>
      <div role="radiogroup" aria-label="Ma note du chapitre sur 5" className="flex items-center">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating !== null && Math.round(rating) === n}
            aria-label={`${n} sur 5`}
            onClick={() => setRating(rating === n ? null : n)}
            className={`flex h-11 w-11 items-center justify-center text-3xl leading-none ${
              rating !== null && n <= Math.round(rating) ? "text-accent" : "text-border"
            }`}
          >
            ★
          </button>
        ))}
      </div>
      <MessageField
        value={content}
        onValue={setContent}
        rows={4}
        maxLength={5000}
        placeholder="Ce que vous avez pensé de ce chapitre…"
        aria-label="Texte de mon avis du chapitre"
        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-base leading-relaxed outline-none focus:border-accent"
      />
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" checked={spoilerAll} onChange={(e) => setSpoilerAll(e.target.checked)} className="h-5 w-5 accent-accent" />
        Tout l&apos;avis est un spoiler
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy || empty}
          onClick={() => save("friends", published ? "Avis mis à jour" : "Avis publié")}
          className={primary}
        >
          {published ? "Mettre à jour" : "Publier aux amis"}
        </button>
        {published ? (
          <button type="button" disabled={busy} onClick={() => save("private", "Avis retiré de la discussion")} className={secondary}>
            Retirer de la discussion
          </button>
        ) : (
          <button type="button" disabled={busy || empty} onClick={() => save("private", "Brouillon enregistré")} className={secondary}>
            Garder en brouillon privé
          </button>
        )}
        {mine && (
          <button type="button" disabled={busy} onClick={remove} className="min-h-11 px-2 text-sm text-danger">
            Supprimer
          </button>
        )}
      </div>
      {published && <p className="text-xs text-muted">Retiré, l&apos;avis repasse en privé; ses réponses sont conservées mais invisibles.</p>}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
