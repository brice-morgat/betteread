"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { SYNC_DONE_EVENT, SYNC_PENDING_EVENT } from "@/lib/goodreadsPopup";
import { discardPending, pendingItems, QUEUE_EVENT, setCurrentUser, SYNCED_EVENT, syncNow } from "@/lib/offlineClient";
import type { QueueItem } from "@/lib/offlineQueue";

/** Rejoue les écritures hors ligne dès que le réseau revient, et affiche l'état de connexion. */
export function SyncManager({ userId }: { userId: string }) {
  // Pendant le rendu: connu avant les effets des composants qui lisent la file.
  setCurrentUser(userId);
  const router = useRouter();
  const [online, setOnline] = useState(true);
  const [items, setItems] = useState<QueueItem[]>([]);
  const [showStuck, setShowStuck] = useState(false);
  const [hideStuck, setHideStuck] = useState(false);
  const pending = items.length;
  // Non envoyées: en échec, ou retenues derrière une écriture du même livre qui l'est.
  const waiting = new Set(items.filter((i) => i.failure === "retry").map((i) => i.ref));
  const stuck = items.filter((i) => i.failure || waiting.has(i.ref));
  const [goodreadsUrl, setGoodreadsUrl] = useState<string | null>(null);
  const [doneNotice, setDoneNotice] = useState(false);

  const refreshCount = useCallback(async () => setItems(await pendingItems()), []);

  const sync = useCallback(async () => {
    if (!navigator.onLine) return;
    await syncNow();
    await refreshCount();
  }, [refreshCount]);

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
    // Quel que soit l'appelant de la synchro, la page reprend ce que le serveur a reçu.
    const onSynced = () => {
      refreshCount();
      router.refresh();
    };
    window.addEventListener(SYNCED_EVENT, onSynced);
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
      window.removeEventListener(SYNCED_EVENT, onSynced);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refreshCount, sync, router]);

  return (
    <>
      {(!online || pending > stuck.length) && (
        <div
          role="status"
          className="fixed inset-x-0 top-0 z-30 bg-foreground px-4 pb-2 pt-[calc(env(safe-area-inset-top,0px)+0.5rem)] text-center text-sm text-background"
        >
          {!online
            ? `Hors ligne. Vos notes sont enregistrées sur cet appareil${pending ? ` (${pending} en attente)` : ""}.`
            : `Synchronisation de ${pending} élément${pending > 1 ? "s" : ""}…`}
        </div>
      )}
      {online && stuck.length > 0 && pending === stuck.length && !hideStuck && (
        <div
          role="status"
          className="fixed inset-x-0 top-0 z-30 bg-foreground px-4 pb-2 pt-[calc(env(safe-area-inset-top,0px)+0.5rem)] text-sm text-background"
        >
          <div className="flex items-center justify-center gap-3">
            <span>
              {stuck.length} écriture{stuck.length > 1 ? "s" : ""} non envoyée{stuck.length > 1 ? "s" : ""}, gardée
              {stuck.length > 1 ? "s" : ""} sur cet appareil.
            </span>
            <button
              onClick={() => setShowStuck((v) => !v)}
              aria-expanded={showStuck}
              className="min-h-11 px-2 underline"
            >
              {showStuck ? "Masquer" : "Voir"}
            </button>
            <button onClick={() => setHideStuck(true)} aria-label="Fermer" className="opacity-70 hover:opacity-100">
              ✕
            </button>
          </div>
          {showStuck && (
            <ul className="mx-auto mt-2 max-h-[60dvh] max-w-xl space-y-2 overflow-y-auto">
              {stuck.map((i) => (
                <li key={i.id} className="rounded-md border border-background/30 p-2">
                  <p className="opacity-70">
                    {i.kind === "session" ? "Séance" : i.kind === "note" ? "Note" : i.kind === "chapter" ? "Chapitre" : "Avis"}
                    {typeof i.payload.rating === "number" && ` (${i.payload.rating}/5)`} ·{" "}
                    {i.failure === "refused" ? "refusé par le serveur" : "nouvel essai plus tard"}
                  </p>
                  <p className="whitespace-pre-line">
                    {i.kind === "chapter"
                      ? `Chapitre ${String(i.payload.chapter)} ${i.payload.read ? "marqué comme lu" : "remis en non lu"}`
                      : String(i.payload.content ?? "")}
                  </p>
                  <div className="mt-1 flex gap-4">
                    <a href={i.kind === "session" ? "/stats" : `/book/${encodeURIComponent(i.ref)}`} className="underline">
                      {i.kind === "session" ? "Voir mes séances" : "Voir le livre"}
                    </a>
                    <button
                      onClick={() => confirm("Effacer définitivement cette écriture ?") && discardPending(i.id)}
                      className="underline"
                    >
                      Abandonner
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {doneNotice && (
        <div
          role="status"
          className="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] z-30 rounded-xl bg-foreground px-4 py-3 text-center text-sm text-background shadow-lg md:bottom-6 md:left-auto md:max-w-sm"
        >
          Synchronisation Goodreads terminée ✓
        </div>
      )}
      {goodreadsUrl && (
        <div
          role="status"
          className="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] z-30 flex items-center gap-3 rounded-xl bg-foreground px-4 py-3 text-sm text-background shadow-lg md:bottom-6 md:left-auto md:max-w-sm"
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
