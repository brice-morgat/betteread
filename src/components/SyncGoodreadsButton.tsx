"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { autoSyncEnabled, requestGoodreadsSync, SYNC_DONE_EVENT } from "@/lib/goodreadsPopup";
import { runServerSync } from "@/lib/serverSyncClient";

/** Un clic: ouvre Goodreads, envoie vos changements, relit votre bibliothèque, puis la fenêtre se ferme. */
export function SyncGoodreadsButton({
  connected,
  lastSyncAt,
  direct = false,
}: {
  connected: boolean;
  lastSyncAt: string | null;
  /** Session confiée au serveur: la synchro se fait sans fenêtre Goodreads. */
  direct?: boolean;
}) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [needsScript, setNeedsScript] = useState(false);

  useEffect(() => {
    const done = () => setBusy(false);
    window.addEventListener(SYNC_DONE_EVENT, done);
    return () => window.removeEventListener(SYNC_DONE_EVENT, done);
  }, []);

  if (!connected) {
    return (
      <Link href="/settings" className="text-sm text-accent underline">
        Connecter Goodreads
      </Link>
    );
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        disabled={busy}
        onClick={async () => {
          if (direct) {
            setBusy(true);
            setMessage(null);
            setMessage((await runServerSync()).message);
            setBusy(false);
            router.refresh();
            return;
          }
          if (!autoSyncEnabled()) return setNeedsScript(true);
          setNeedsScript(false);
          setBusy(true);
          requestGoodreadsSync(undefined, { full: true }); // doit partir directement du clic (sinon fenêtre bloquée)
          setTimeout(() => setBusy(false), 3 * 60_000); // garde-fou si la fenêtre ne répond jamais
        }}
        className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground disabled:opacity-60"
      >
        {busy ? "Synchronisation…" : "⟳ Synchroniser avec Goodreads"}
      </button>
      <span className="text-xs text-muted">
        {lastSyncAt ? `Dernière synchro: ${new Date(lastSyncAt).toLocaleString("fr-FR")}` : "Jamais synchronisé"}
      </span>
      {message && (
        <span role="status" className="max-w-xs text-right text-xs text-muted">
          {message}
        </span>
      )}
      {needsScript && (
        <span role="alert" className="max-w-xs text-right text-xs text-red-600">
          Installez d&apos;abord le script automatique sur cet appareil:{" "}
          <Link href="/settings" className="underline">
            Réglages
          </Link>
          .
        </span>
      )}
    </div>
  );
}
