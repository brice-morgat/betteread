"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { SYNC_DONE_EVENT, SYNC_PENDING_EVENT } from "@/lib/goodreadsPopup";
import { pendingItems, QUEUE_EVENT, SYNCED_EVENT, syncNow } from "@/lib/offlineClient";

/** Rejoue les écritures hors ligne dès que le réseau revient, et affiche l'état de connexion. */
export function SyncManager() {
  const router = useRouter();
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  const [goodreadsUrl, setGoodreadsUrl] = useState<string | null>(null);
  const [doneNotice, setDoneNotice] = useState(false);

  const refreshCount = useCallback(async () => setPending((await pendingItems()).length), []);

  const sync = useCallback(async () => {
    if (!navigator.onLine) return;
    const sent = await syncNow();
    await refreshCount();
    if (sent > 0) router.refresh();
  }, [refreshCount, router]);

  useEffect(() => {
    setOnline(navigator.onLine);
    refreshCount();
    sync();

    const goOnline = () => {
      setOnline(true);
      sync();
    };
    const goOffline = () => setOnline(false);
    const onVisible = () => document.visibilityState === "visible" && sync();

    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    window.addEventListener(QUEUE_EVENT, refreshCount);
    window.addEventListener(SYNCED_EVENT, refreshCount);
    const onGoodreads = (e: Event) => setGoodreadsUrl((e as CustomEvent<{ url: string }>).detail.url);
    const onGoodreadsDone = () => {
      setGoodreadsUrl(null);
      setDoneNotice(true);
      router.refresh(); // recharge les listes avec ce que Goodreads a renvoyé
      setTimeout(() => setDoneNotice(false), 4000);
    };
    window.addEventListener(SYNC_PENDING_EVENT, onGoodreads);
    window.addEventListener(SYNC_DONE_EVENT, onGoodreadsDone);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener(SYNC_PENDING_EVENT, onGoodreads);
      window.removeEventListener(SYNC_DONE_EVENT, onGoodreadsDone);
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
      window.removeEventListener(QUEUE_EVENT, refreshCount);
      window.removeEventListener(SYNCED_EVENT, refreshCount);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refreshCount, sync, router]);

  return (
    <>
      {(!online || pending > 0) && (
        <div
          role="status"
          className="fixed inset-x-0 top-0 z-30 bg-foreground px-4 py-2 text-center text-sm text-background"
        >
          {!online
            ? `Hors ligne. Vos notes sont enregistrées sur cet appareil${pending ? ` (${pending} en attente)` : ""}.`
            : `Synchronisation de ${pending} élément${pending > 1 ? "s" : ""}…`}
        </div>
      )}
      {doneNotice && (
        <div
          role="status"
          className="fixed inset-x-3 bottom-20 z-30 rounded-xl bg-foreground px-4 py-3 text-center text-sm text-background shadow-lg md:bottom-6 md:left-auto md:max-w-sm"
        >
          Synchronisation Goodreads terminée ✓
        </div>
      )}
      {goodreadsUrl && (
        <div
          role="status"
          className="fixed inset-x-3 bottom-20 z-30 flex items-center gap-3 rounded-xl bg-foreground px-4 py-3 text-sm text-background shadow-lg md:bottom-6 md:left-auto md:max-w-sm"
        >
          <span className="flex-1">Changement en attente d&apos;envoi vers Goodreads.</span>
          {/* Un vrai lien cliqué par l'utilisateur: jamais bloqué comme fenêtre surgissante. */}
          <a
            href={goodreadsUrl}
            target="brsync"
            onClick={() => setGoodreadsUrl(null)}
            className="rounded-md bg-accent px-3 py-1 font-medium text-accent-foreground"
          >
            Envoyer
          </a>
          <button onClick={() => setGoodreadsUrl(null)} aria-label="Fermer" className="opacity-70 hover:opacity-100">
            ✕
          </button>
        </div>
      )}
    </>
  );
}
