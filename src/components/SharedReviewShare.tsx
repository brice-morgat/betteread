"use client";

import Link from "next/link";
import { useState } from "react";
import type { ShareState } from "@/lib/social/reviews";
import { request } from "./social/client";

/** Bloc « Partage » de l'avis: état local, appel séparé de l'enregistrement (rien ne part vers Goodreads). */
export function SharedReviewShare({ bookRef, initial, saved }: { bookRef: string; initial: ShareState; saved: boolean }) {
  const [state, setState] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [error, setError] = useState<string | null>(null);
  const shared = state.visibility === "friends";
  const canShare = state.hasHandle && (saved || state.hasReview);

  async function send(patch: { visibility: "private" | "friends"; spoilerAll?: boolean }) {
    setBusy(true);
    setError(null);
    try {
      const next = await request<ShareState>("/api/reviews/share", "PATCH", { ref: bookRef, ...patch });
      setState(next);
      setSaid(next.visibility === "friends" ? "Avis partagé" : "Avis privé");
    } catch (e) {
      setError(navigator.onLine ? (e as Error).message : "Reconnectez-vous pour publier.");
    } finally {
      setBusy(false);
    }
  }

  const label = shared ? `Partagé avec ${state.friendCount} ami${state.friendCount > 1 ? "s" : ""}` : "Privé";
  return (
    <section aria-labelledby="share-title" className="space-y-2 rounded-xl border border-border p-3">
      <h3 id="share-title" className="font-medium">
        Partage
      </h3>
      <div className="flex min-h-11 items-center justify-between gap-3">
        <span className="text-sm">
          Partager cet avis avec mes amis
          <span className="block text-xs text-muted">{label}</span>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={shared}
          aria-label="Partager cet avis avec mes amis"
          disabled={busy || (!shared && !canShare)}
          onClick={() => send({ visibility: shared ? "private" : "friends", spoilerAll: state.spoilerAll })}
          className={`relative h-11 w-16 shrink-0 rounded-full border border-border transition-colors disabled:opacity-50 motion-reduce:transition-none ${shared ? "bg-accent" : "bg-background"}`}
        >
          <span
            aria-hidden
            className={`absolute top-1 h-8 w-8 rounded-full bg-surface shadow transition-all motion-reduce:transition-none ${shared ? "left-7" : "left-1"}`}
          />
        </button>
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={state.spoilerAll}
          disabled={busy || (!saved && !state.hasReview)}
          onChange={(e) => send({ visibility: state.visibility, spoilerAll: e.target.checked })}
          className="h-5 w-5 accent-accent"
        />
        Tout l&apos;avis est un spoiler
      </label>
      {!state.hasHandle && (
        <p className="text-sm text-muted">
          Choisissez d&apos;abord un pseudo pour partager.{" "}
          <Link href="/profile" className="text-accent underline">
            Mon profil
          </Link>
        </p>
      )}
      {state.hasHandle && !saved && !state.hasReview && <p className="text-sm text-muted">Enregistrez d&apos;abord votre avis pour le partager.</p>}
      <p className="text-xs text-muted">Votre avis reste synchronisé avec Goodreads comme avant. Le partage n&apos;envoie rien à Goodreads.</p>
      <span role="status" className="sr-only">
        {said}
      </span>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
