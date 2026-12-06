"use client";
import { useState } from "react";
import Link from "next/link";
import { currentUser } from "@/lib/offlineClient";
import type { NotificationItem } from "@/lib/social/notifications";
import { relativeDate } from "@/lib/social/format";
import { PULSE_EVENT } from "@/lib/social/pulse";
import { Portrait } from "./Portrait";
import { request, secondary } from "./client";

type Page = { items: NotificationItem[]; nextCursor: string | null };

/** Centre de notifications: libellés fixes (aucun extrait), un tap ouvre la cible et marque lu. */
export function NotificationList({ initial }: { initial: Page }) {
  const [page, setPage] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const unread = page.items.some((i) => !i.read);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const markAll = () =>
    run(async () => {
      await request("/api/notifications/read", "POST", { all: true });
      setPage((p) => ({ ...p, items: p.items.map((i) => ({ ...i, read: true })) }));
      window.dispatchEvent(new Event(PULSE_EVENT));
    });
  const more = () =>
    run(async () => {
      if (!page.nextCursor) return;
      const next = await request<Page>("/api/notifications?cursor=" + encodeURIComponent(page.nextCursor));
      setPage((p) => ({ items: [...p.items, ...next.items], nextCursor: next.nextCursor }));
    });
  // La navigation n'attend pas: `keepalive` laisse partir la requête même si la page change.
  function open(item: NotificationItem) {
    if (item.read) return;
    setPage((p) => ({ ...p, items: p.items.map((i) => (i.id === item.id ? { ...i, read: true } : i)) }));
    void fetch("/api/notifications/read", {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json", "x-br-user": currentUser() },
      body: JSON.stringify({ ids: [item.id] }),
    })
      .then(() => window.dispatchEvent(new Event(PULSE_EVENT)))
      .catch(() => {});
  }

  if (!page.items.length)
    return <p className="rounded-2xl border border-border bg-surface p-5 text-muted">Aucune notification pour l’instant.</p>;
  return (
    <div className="space-y-4">
      {unread && (
        <button type="button" className={secondary} disabled={busy} onClick={() => void markAll()}>
          Tout marquer comme lu
        </button>
      )}
      <ul className="divide-y divide-border rounded-2xl border border-border bg-surface px-4">
        {page.items.map((i) => {
          const when = relativeDate(i.createdAt);
          return (
            <li key={i.id}>
              <Link
                href={i.href}
                onClick={() => open(i)}
                aria-label={`${i.read ? "" : "Non lu: "}${i.text}, ${when}`}
                className="flex min-h-16 items-center gap-3 py-2"
              >
                <Portrait person={{ ...i.actor, bio: null }} />
                <span className="min-w-0 flex-1">
                  <span className={`line-clamp-2 ${i.read ? "" : "font-semibold"}`}>{i.text}</span>
                  <span className="text-sm text-muted">{when}</span>
                </span>
                {!i.read && <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full bg-accent" />}
              </Link>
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
