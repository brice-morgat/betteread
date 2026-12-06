"use client";

import { useCallback, useEffect, useState } from "react";
import { currentUser } from "@/lib/offlineClient";
import type { CommentDTO } from "@/lib/social/reviews";
import { MessageField } from "./MessageField";
import { Sheet } from "./Sheet";
import { SpoilerText } from "./SpoilerText";
import { primary, request, secondary } from "./social/client";

const LATEST = 3;
type Page = { items: CommentDTO[]; nextCursor: string | null; total: number };
type Compose = { mode: "new"; parent: CommentDTO | null } | { mode: "edit"; comment: CommentDTO };
const draftKey = (reviewId: string, parentId: string | null) => `br:draft:comment:${currentUser()}:${reviewId}:${parentId ?? ""}`;
const when = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

/** Fil de réponses d'un avis final: 3 dernières, « Voir les N autres », répondre / modifier / supprimer les siennes. */
export function SharedReviewThread({ reviewId, initialCount, canReply }: { reviewId: string; initialCount: number; canReply: boolean }) {
  const [items, setItems] = useState<CommentDTO[]>([]);
  const [total, setTotal] = useState(initialCount);
  const [cursor, setCursor] = useState<string | null>(null);
  const [reveal, setReveal] = useState(false);
  const [compose, setCompose] = useState<Compose | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState("");

  const load = useCallback(
    async (opts: { more?: string | null; reveal?: boolean } = {}) => {
      const q = new URLSearchParams({ reviewId, take: String(opts.more ? 20 : LATEST) });
      if (opts.more) q.set("cursor", opts.more);
      if (opts.reveal) q.set("reveal", "1");
      try {
        const page = await request<Page>(`/api/comments?${q}`);
        // Le serveur renvoie du plus récent au plus ancien: affichage chronologique.
        const chrono = [...page.items].reverse();
        setItems((prev) => (opts.more ? [...chrono, ...prev] : chrono));
        setCursor(page.nextCursor);
        setTotal(page.total);
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [reviewId],
  );

  useEffect(() => {
    if (initialCount > 0) void load();
  }, [initialCount, load]);

  async function remove(c: CommentDTO) {
    if (!confirm("Supprimer cette réponse ?")) return;
    try {
      await request(`/api/comments/${encodeURIComponent(c.id)}`, "DELETE");
      setSaid("Réponse supprimée");
      await load({ reveal });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const hidden = total - items.length;
  const anyLocked = items.some((c) => c.locked);
  return (
    <div className="mt-3 space-y-2">
      {hidden > 0 && cursor && (
        <button type="button" onClick={() => load({ more: cursor, reveal })} className="min-h-11 text-sm text-accent">
          Voir {hidden > 1 ? `les ${hidden} autres réponses` : "l'autre réponse"}
        </button>
      )}
      {items.length > 0 && (
        <ol aria-label="Réponses" className="space-y-2 border-l-2 border-border pl-3">
          {items.map((c) => (
            <li key={c.id} className="text-sm">
              <div className="flex items-center gap-2">
                <span className="font-medium">{c.author.name || c.author.handle}</span>
                {c.replyTo && <span className="text-muted">@{c.replyTo}</span>}
                <span className="text-xs text-muted">
                  {when(c.createdAt)}
                  {c.edited && " · modifié"}
                </span>
              </div>
              {c.deleted ? (
                <p className="italic text-muted">Message supprimé</p>
              ) : c.content !== null ? (
                <p className="mt-1">
                  <SpoilerText text={c.content} />
                </p>
              ) : (
                <p className="mt-1 italic text-muted">Réponse masquée tant que vous n&apos;avez pas terminé le livre.</p>
              )}
              {!c.deleted && (
                <div className="flex flex-wrap gap-1">
                  {canReply && (
                    <button type="button" onClick={() => setCompose({ mode: "new", parent: c })} className="min-h-11 px-2 text-xs text-accent">
                      Répondre
                    </button>
                  )}
                  {c.mine && (
                    <>
                      <button type="button" onClick={() => setCompose({ mode: "edit", comment: c })} className="min-h-11 px-2 text-xs text-muted">
                        Modifier
                      </button>
                      <button type="button" onClick={() => remove(c)} className="min-h-11 px-2 text-xs text-danger">
                        Supprimer
                      </button>
                    </>
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {anyLocked && !reveal && (
        <button
          type="button"
          aria-expanded={false}
          onClick={() => {
            setReveal(true);
            void load({ reveal: true });
          }}
          className={`${secondary} w-full`}
        >
          Lire les réponses (peuvent contenir des spoilers)
        </button>
      )}
      {canReply && (
        <button type="button" onClick={() => setCompose({ mode: "new", parent: null })} className={secondary}>
          Répondre
        </button>
      )}
      <span role="status" className="sr-only">
        {said}
      </span>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {compose && (
        <ReplySheet
          reviewId={reviewId}
          compose={compose}
          onClose={() => setCompose(null)}
          onDone={async (message) => {
            setCompose(null);
            setSaid(message);
            await load({ reveal });
          }}
        />
      )}
    </div>
  );
}

function ReplySheet({ reviewId, compose, onClose, onDone }: { reviewId: string; compose: Compose; onClose: () => void; onDone: (m: string) => void }) {
  const editing = compose.mode === "edit" ? compose.comment : null;
  const parent = compose.mode === "new" ? compose.parent : null;
  const key = draftKey(reviewId, editing ? `edit:${editing.id}` : (parent?.id ?? null));
  const [text, setText] = useState(() => {
    if (editing) return editing.content ?? "";
    try {
      return localStorage.getItem(key) ?? "";
    } catch {
      return "";
    }
  });
  const [spoilerAll, setSpoilerAll] = useState(editing?.spoilerAll ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function change(value: string) {
    setText(value);
    try {
      localStorage.setItem(key, value);
    } catch {
      /* stockage indisponible */
    }
  }

  async function send() {
    setBusy(true);
    setError(null);
    try {
      if (editing) await request(`/api/comments/${encodeURIComponent(editing.id)}`, "PATCH", { content: text, spoilerAll });
      else await request("/api/comments", "POST", { target: { type: "review", id: reviewId }, parentId: parent?.id ?? null, content: text, spoilerAll });
      try {
        localStorage.removeItem(key);
      } catch {
        /* ignoré */
      }
      onDone(editing ? "Réponse modifiée" : "Réponse envoyée");
    } catch (e) {
      // Hors ligne: le brouillon reste sur l'appareil.
      setError(navigator.onLine ? (e as Error).message : "Reconnectez-vous pour publier.");
    } finally {
      setBusy(false);
    }
  }

  const who = parent ? parent.author.handle ?? parent.author.name : null;
  return (
    <Sheet
      open
      onClose={onClose}
      title={editing ? "Modifier ma réponse" : who ? `Répondre à @${who}` : "Répondre à l'avis"}
      footer={
        <button type="button" disabled={busy || !text.trim()} onClick={send} className={`${primary} w-full`}>
          {editing ? "Enregistrer" : "Envoyer"}
        </button>
      }
    >
      <MessageField
        data-autofocus
        value={text}
        onValue={change}
        rows={5}
        maxLength={2000}
        aria-label="Votre réponse"
        placeholder="Votre réponse…"
        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-base outline-none focus:border-accent"
      />
      <div className="mt-1 flex items-center justify-between gap-3">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={spoilerAll} onChange={(e) => setSpoilerAll(e.target.checked)} className="h-5 w-5 accent-accent" />
          Toute la réponse est un spoiler
        </label>
        <span className="text-xs text-muted">{text.length}/2000</span>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </Sheet>
  );
}

