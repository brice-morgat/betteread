"use client";

import { useEffect, useState } from "react";
import type { DiscussionComment } from "@/lib/social/discussions";
import { MessageField } from "./MessageField";
import { Sheet } from "./Sheet";
import { primary, request } from "./social/client";

/** Répondre à un avis (`to`), à une réponse (`parent`) ou modifier sa réponse (`edit`). */
export type ReplyTarget = { reviewId: string; to?: string; parent?: DiscussionComment; edit?: DiscussionComment };

export function DiscussionReplySheet({
  target,
  onClose,
  onSent,
}: {
  target: ReplyTarget | null;
  onClose: () => void;
  onSent: (message: string) => void;
}) {
  const [content, setContent] = useState("");
  const [spoilerAll, setSpoilerAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setContent(target?.edit?.content ?? "");
    setSpoilerAll(target?.edit?.spoilerAll ?? false);
    setError(null);
  }, [target]);

  if (!target) return null;
  const to = target.parent?.author.name ?? target.to;
  const title = target.edit ? "Modifier ma réponse" : `Répondre à ${to ?? "l'avis"}`;

  async function send() {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      if (target.edit) {
        await request(`/api/discussions/comments/${encodeURIComponent(target.edit.id)}`, "PATCH", { content, spoilerAll });
        onSent("Réponse modifiée");
      } else {
        await request("/api/discussions/comments", "POST", {
          chapterReviewId: target.reviewId,
          parentId: target.parent?.id ?? null,
          content,
          spoilerAll,
        });
        onSent("Réponse envoyée");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      footer={
        <button type="button" disabled={busy || !content.trim()} onClick={send} className={`${primary} w-full`}>
          {target.edit ? "Enregistrer" : "Envoyer"}
        </button>
      }
    >
      <div className="space-y-3">
        {target.parent?.author.handle && !target.edit && <p className="text-sm text-muted">@{target.parent.author.handle}</p>}
        <MessageField
          value={content}
          onValue={setContent}
          rows={4}
          maxLength={2000}
          data-autofocus
          placeholder="Votre réponse…"
          aria-label="Texte de la réponse"
          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-base leading-relaxed outline-none focus:border-accent"
        />
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" checked={spoilerAll} onChange={(e) => setSpoilerAll(e.target.checked)} className="h-5 w-5 accent-accent" />
          Toute la réponse est un spoiler
        </label>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}
