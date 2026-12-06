"use client";
/* eslint-disable @next/next/no-img-element */
import { useState } from "react";
import Link from "next/link";
import type { FeedItem } from "@/lib/social/activity";
import { relativeDate } from "@/lib/social/format";
import { Portrait } from "./Portrait";
import { request, secondary } from "./client";

type Page = { items: FeedItem[]; nextCursor: string | null };

/** Fil d'activité des amis: une colonne, du plus récent au plus ancien, « Voir plus » (pas de défilement infini). */
export function FeedList({ initial }: { initial: Page }) {
  const [page, setPage] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function more() {
    if (!page.nextCursor) return;
    setBusy(true);
    setError("");
    try {
      const next = await request<Page>("/api/feed?cursor=" + encodeURIComponent(page.nextCursor));
      setPage({ items: [...page.items, ...next.items], nextCursor: next.nextCursor });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!page.items.length)
    return (
      <p className="rounded-2xl border border-border bg-surface p-5 text-muted">
        Rien de nouveau. Vos amis apparaissent ici quand ils partagent leur activité.
      </p>
    );
  return (
    <div className="space-y-4">
      <ul className="divide-y divide-border rounded-2xl border border-border bg-surface px-4">
        {page.items.map((i) => {
          const when = relativeDate(i.createdAt);
          return (
            <li key={i.id} className="py-2">
              <Link href={i.href} aria-label={`${i.text}, ${when}`} className="flex min-h-16 items-center gap-3">
                <Portrait person={{ ...i.actor, bio: null }} />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2">{i.text}</span>
                  <span className="text-sm text-muted">
                    {i.rating ? `${"★".repeat(Math.round(i.rating))} · ` : ""}
                    {when}
                  </span>
                </span>
                {i.book?.coverUrl && (
                  <img src={i.book.coverUrl} alt="" loading="lazy" className="h-[60px] w-10 shrink-0 rounded bg-border object-cover" />
                )}
              </Link>
              {i.reviewHref && (
                <Link href={i.reviewHref} className="ml-14 inline-flex min-h-11 items-center text-sm text-accent underline">
                  Voir son avis
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      {page.nextCursor && (
        <button type="button" className={secondary} disabled={busy} onClick={() => void more()}>
          Voir plus
        </button>
      )}
      {error && <p role="alert" className="text-danger">{error}</p>}
    </div>
  );
}
