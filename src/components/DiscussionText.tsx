"use client";

import { useState } from "react";
import { SpoilerText } from "./SpoilerText";
import { Portrait } from "./social/Portrait";
import type { DiscussionAuthor } from "@/lib/social/discussions";

/** Texte d'un avis ou d'une réponse: passages `||…||` masqués; « tout est un spoiler » replié derrière un bouton. */
export function DiscussionText({ text, spoilerAll }: { text: string; spoilerAll: boolean }) {
  const [shown, setShown] = useState(false);
  if (!text) return null;
  if (spoilerAll && !shown)
    return (
      <button
        type="button"
        onClick={() => setShown(true)}
        className="min-h-11 rounded-lg border border-dashed border-accent/60 bg-accent/10 px-3 text-left text-sm"
      >
        Message entièrement spoiler: afficher
      </button>
    );
  return (
    <p className="text-base leading-relaxed">
      <SpoilerText text={text} />
    </p>
  );
}

export const formatRating = (r: number) => `${String(r).replace(".", ",")} sur 5`;
export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });

/** Note en étoiles (lecture seule, étoiles pleines arrondies; la valeur exacte est lue par les lecteurs d'écran). */
export function RatingStars({ rating }: { rating: number }) {
  return (
    <span role="img" aria-label={formatRating(rating)} className="text-accent">
      {"★".repeat(Math.round(rating))}
      <span className="text-border">{"★".repeat(5 - Math.round(rating))}</span>
    </span>
  );
}

export function AuthorLine({ author, date, edited }: { author: DiscussionAuthor; date: string; edited: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Portrait person={{ ...author, bio: null }} />
      <div className="min-w-0">
        <p className="truncate font-medium">{author.name}</p>
        <p className="text-xs text-muted">
          {formatDate(date)}
          {edited && " · modifié"}
        </p>
      </div>
    </div>
  );
}
