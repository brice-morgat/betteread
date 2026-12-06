"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { ChapterThread } from "@/lib/social/discussions";
import { DiscussionCard } from "./DiscussionCard";
import { DiscussionMine } from "./DiscussionMine";
import { Sheet } from "./Sheet";
import { secondary, request } from "./social/client";
import { UnreadBadge } from "./UnreadBadge";

const LOCKED = "La discussion apparaît quand vous avez lu ce chapitre.";

/**
 * Section « Discussion » du panneau d'un chapitre. Le serveur ne renvoie rien tant que le chapitre n'est pas lu
 * (ou le livre terminé): l'interface affiche alors un message fixe, identique qu'il y ait des messages ou non.
 */
export function DiscussionSection({
  bookRef,
  chapter,
  chapterName,
  read,
  unread = 0,
}: {
  bookRef: string;
  chapter: number;
  chapterName: string;
  read: boolean;
  unread?: number;
}) {
  const router = useRouter();
  const [thread, setThread] = useState<ChapterThread | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");

  const load = useCallback(async () => {
    setError(null);
    try {
      setThread(await request<ChapterThread>(`/api/discussions?ref=${encodeURIComponent(bookRef)}&chapter=${chapter}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur");
    }
  }, [bookRef, chapter]);

  // Rechargée quand l'état « lu » change (démarquer masque de nouveau la discussion).
  useEffect(() => {
    setThread(null);
    void load();
  }, [load, read]);

  // À l'ouverture: messages du chapitre marqués lus, puis la pastille du carré est rafraîchie.
  useEffect(() => {
    const bookId = thread?.visible ? thread.bookId : null;
    if (!open || !bookId) return;
    request<{ marked: number }>("/api/notifications/read", "POST", { bookId, chapter })
      .then((r) => r.marked > 0 && router.refresh())
      .catch(() => {});
  }, [open, thread, chapter, router]);

  const changed = (message: string) => {
    setStatus(message);
    void load();
    router.refresh();
  };

  if (thread && !thread.visible) {
    return (
      <section aria-label="Discussion" className="border-t border-border pt-3">
        <h4 className="font-medium">Discussion</h4>
        <p className="text-sm text-muted">{LOCKED}</p>
      </section>
    );
  }

  const count = thread?.visible ? thread.items.length : null;
  return (
    <section aria-label="Discussion" className="border-t border-border pt-3">
      <button type="button" onClick={() => setOpen(true)} disabled={!thread} className={`${secondary} relative gap-2`}>
        Discussion{count !== null && count > 0 ? ` (${count})` : ""}
        <UnreadBadge count={unread} inline />
      </button>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
      {open && thread?.visible && (
        <Sheet open onClose={() => setOpen(false)} title={`${chapterName} · Discussion`} fullHeight>
          <div className="space-y-4">
            <p role="status" className="text-sm text-muted empty:hidden">
              {status}
            </p>
            <DiscussionMine key={thread.mine?.updatedAt ?? "new"} bookRef={bookRef} chapter={chapter} mine={thread.mine} onSaved={changed} />
            {thread.myThread && (
              <ol aria-label="Mon avis publié" className="space-y-3">
                <DiscussionCard review={thread.myThread} viewerTotal={thread.viewerTotal} onChanged={changed} />
              </ol>
            )}
            {thread.items.length > 0 ? (
              <ol aria-label={`Avis des amis sur le chapitre ${chapter}`} className="space-y-3">
                {thread.items.map((r) => (
                  <DiscussionCard key={r.id} review={r} viewerTotal={thread.viewerTotal} onChanged={changed} />
                ))}
              </ol>
            ) : thread.hasFriends ? (
              <p className="text-sm text-muted">Aucun ami n&apos;a encore publié d&apos;avis sur ce chapitre.</p>
            ) : (
              <p className="text-sm text-muted">
                Invitez un proche pour discuter.{" "}
                <Link href="/friends"className="text-accent hover:underline">
                  Inviter
                </Link>
              </p>
            )}
          </div>
        </Sheet>
      )}
    </section>
  );
}
