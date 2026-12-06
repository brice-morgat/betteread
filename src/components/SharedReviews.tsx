"use client";

import { useState } from "react";
import type { FriendReviewDTO } from "@/lib/social/reviews";
import { SharedReviewThread } from "./SharedReviewThread";
import { SpoilerText } from "./SpoilerText";
import { Portrait } from "./social/Portrait";
import { request, secondary } from "./social/client";

type Page = { items: FriendReviewDTO[]; nextCursor: string | null; finished: boolean };
const fr = (n: number) => String(n).replace(".", ",");

/** Étoiles en lecture seule (quarts d'étoile arrondis à l'affichage). */
export function ReadOnlyStars({ rating, who }: { rating: number; who: string }) {
  return (
    <span role="img" aria-label={`Note de ${who}: ${fr(rating)} sur 5`} className="text-lg leading-none">
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} aria-hidden className={n <= Math.round(rating) ? "text-accent" : "text-border"}>
          ★
        </span>
      ))}
    </span>
  );
}

/** « Avis de mes amis »: une carte par ami ayant partagé son avis; texte replié selon la règle anti-spoil. */
export function SharedReviews({ bookRef, initial }: { bookRef: string; initial: Page }) {
  const [items, setItems] = useState(initial.items);
  const [cursor, setCursor] = useState(initial.nextCursor);
  const [error, setError] = useState<string | null>(null);

  async function more() {
    try {
      const page = await request<Page>(`/api/reviews/friends?${new URLSearchParams({ ref: bookRef, cursor: cursor ?? "" })}`);
      setItems((prev) => [...prev, ...page.items]);
      setCursor(page.nextCursor);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function reveal(id: string) {
    try {
      const page = await request<Page>(`/api/reviews/friends?${new URLSearchParams({ ref: bookRef, id, reveal: "1" })}`);
      const next = page.items[0];
      if (next) setItems((prev) => prev.map((r) => (r.id === id ? next : r)));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="space-y-4">
      <ol aria-label="Avis de mes amis" className="space-y-4">
        {items.map((r) => {
          const who = r.author.name || r.author.handle || "Un ami";
          return (
            <li key={r.id} className="rounded-xl border border-border p-4">
              <div className="flex items-center gap-3">
                <Portrait person={r.author} />
                <div className="min-w-0">
                  <p className="truncate font-medium">{who}</p>
                  <p className="text-xs text-muted">
                    {new Date(r.updatedAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}
                    {r.edited && " · modifié"}
                  </p>
                </div>
              </div>
              {r.rating !== null && (
                <div className="mt-2">
                  <ReadOnlyStars rating={r.rating} who={who} />
                </div>
              )}
              {r.content !== null ? (
                r.content && (
                  <p className="mt-2 text-base leading-relaxed">
                    <SpoilerText text={r.content} />
                  </p>
                )
              ) : r.spoilerAll ? (
                <p className="mt-2 text-sm italic text-muted">Cet avis contient des spoilers: il s&apos;affichera quand vous aurez terminé le livre.</p>
              ) : (
                <button type="button" aria-expanded={false} onClick={() => reveal(r.id)} className={`${secondary} mt-2 w-full`}>
                  Lire l&apos;avis (peut contenir des spoilers)
                </button>
              )}
              <SharedReviewThread reviewId={r.id} initialCount={r.commentCount} canReply />
            </li>
          );
        })}
      </ol>
      {cursor && (
        <button type="button" onClick={more} className={`${secondary} w-full`}>
          Voir plus d&apos;avis
        </button>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
