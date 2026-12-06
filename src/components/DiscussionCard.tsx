"use client";

import { useState } from "react";
import type { DiscussionComment, DiscussionReview } from "@/lib/social/discussions";
import { AuthorLine, DiscussionText, RatingStars } from "./DiscussionText";
import { DiscussionReplySheet, type ReplyTarget } from "./DiscussionReplySheet";
import { request, secondary } from "./social/client";

const SHOWN = 3;

/** Avis d'un ami (ou le mien publié) et son fil de réponses (une seule couche d'indentation). */
export function DiscussionCard({
  review,
  viewerTotal,
  onChanged,
}: {
  review: DiscussionReview;
  viewerTotal: number | null;
  onChanged: (message: string) => void;
}) {
  const [all, setAll] = useState(false);
  const [target, setTarget] = useState<ReplyTarget | null>(null);
  const hidden = review.comments.length - SHOWN;
  const comments = all || hidden <= 0 ? review.comments : review.comments.slice(-SHOWN);
  const differs = review.authorTotal !== null && viewerTotal !== null && review.authorTotal !== viewerTotal;

  return (
    <li className="space-y-3 rounded-xl border border-border bg-surface p-3">
      <AuthorLine author={review.author} date={review.createdAt} edited={review.edited} />
      {review.rating !== null && <RatingStars rating={review.rating} />}
      <DiscussionText text={review.content} spoilerAll={review.spoilerAll} />
      {differs && (
        <p className="text-xs text-muted">
          Ses chapitres: {review.authorTotal}, les vôtres: {viewerTotal}: la numérotation peut différer.
        </p>
      )}

      {review.comments.length > 0 && (
        <ol aria-label={`Réponses à ${review.author.name}`} className="space-y-3 border-l-2 border-border pl-3">
          {hidden > 0 && !all && (
            <li>
              <button type="button" onClick={() => setAll(true)} className="min-h-11 text-sm text-accent hover:underline">
                Voir les {hidden} autres
              </button>
            </li>
          )}
          {comments.map((c) => (
            <Reply key={c.id} comment={c} onReply={() => setTarget({ reviewId: review.id, parent: c })} onEdit={() => setTarget({ reviewId: review.id, edit: c })} onChanged={onChanged} />
          ))}
          {review.moreComments && <li className="text-xs text-muted">Seules les réponses les plus récentes sont affichées.</li>}
        </ol>
      )}

      <button type="button" onClick={() => setTarget({ reviewId: review.id, to: review.author.name })} className={secondary}>
        Répondre
      </button>
      <DiscussionReplySheet target={target} onClose={() => setTarget(null)} onSent={(m) => { setTarget(null); onChanged(m); }} />
    </li>
  );
}

function Reply({
  comment: c,
  onReply,
  onEdit,
  onChanged,
}: {
  comment: DiscussionComment;
  onReply: () => void;
  onEdit: () => void;
  onChanged: (message: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  async function remove() {
    if (!window.confirm("Supprimer cette réponse ?")) return;
    try {
      await request(`/api/discussions/comments/${encodeURIComponent(c.id)}`, "DELETE");
      onChanged("Réponse supprimée");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur");
    }
  }
  return (
    <li className="space-y-1">
      <AuthorLine author={c.author} date={c.createdAt} edited={c.edited} />
      {c.deleted ? (
        <p className="text-sm italic text-muted">Message supprimé</p>
      ) : (
        <>
          {c.replyTo && <p className="text-xs text-muted">en réponse à @{c.replyTo}</p>}
          <DiscussionText text={c.content} spoilerAll={c.spoilerAll} />
          <div className="flex flex-wrap gap-1">
            <button type="button" onClick={onReply} className="min-h-11 px-2 text-sm text-accent">
              Répondre
            </button>
            {c.mine && (
              <>
                <button type="button" onClick={onEdit} className="min-h-11 px-2 text-sm text-muted">
                  Modifier
                </button>
                <button type="button" onClick={remove} className="min-h-11 px-2 text-sm text-danger">
                  Supprimer
                </button>
              </>
            )}
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </li>
  );
}
