"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { disconnectGoodreadsSession } from "@/app/actions";
import { runServerSync } from "@/lib/serverSyncClient";

const button = "rounded-lg border border-border px-3 py-1.5 hover:border-accent disabled:opacity-50";

/** Connexion directe: l'extension envoie la session Goodreads, puis le serveur synchronise seul. */
export function GoodreadsDirect({
  token,
  savedAt,
  expired,
}: {
  token: string;
  savedAt: string | null;
  expired: boolean;
}) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [busy, startTransition] = useTransition();

  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface p-4 text-sm">
      <p className="font-medium">Connexion directe (recommandée)</p>
      <p className="text-muted">
        Le serveur BetterRead garde votre session Goodreads, chiffrée, et synchronise lui-même: plus de pages à envoyer.
        Cette session donne accès à votre compte Goodreads: n&apos;activez ceci que sur un serveur auquel vous faites
        confiance.
      </p>
      <p>
        {savedAt ? (
          <>Session enregistrée le {new Date(savedAt).toLocaleString("fr-FR")}.</>
        ) : expired ? (
          <span className="text-red-600">Goodreads a refusé la session: renvoyez-la avec l&apos;extension.</span>
        ) : (
          <span className="text-muted">Aucune session enregistrée.</span>
        )}
      </p>
      <ol className="list-decimal space-y-1 pl-5 text-muted">
        <li>Installez l&apos;extension BetterRead (dossier «extension») et connectez-vous à goodreads.com.</li>
        <li>Copiez le code de connexion ci-dessous et collez-le dans l&apos;extension.</li>
        <li>Dans l&apos;extension, touchez «Envoyer ma session», puis revenez ici.</li>
      </ol>
      <div className="flex flex-wrap gap-2">
        <button
          className={button}
          onClick={async () => {
            await navigator.clipboard.writeText(`${window.location.origin}#${token}`);
            setCopied(true);
          }}
        >
          {copied ? "Code copié ✓" : "Copier le code de connexion"}
        </button>
        <button className={button} onClick={() => router.refresh()}>
          Actualiser
        </button>
        {savedAt && (
          <>
            <button
              disabled={syncing}
              className="rounded-lg bg-accent px-3 py-1.5 font-medium text-accent-foreground disabled:opacity-60"
              onClick={async () => {
                setSyncing(true);
                setMessage(null);
                setMessage((await runServerSync()).message);
                setSyncing(false);
                router.refresh();
              }}
            >
              {syncing ? "Synchronisation…" : "Synchroniser maintenant"}
            </button>
            <button
              disabled={busy}
              className="underline hover:text-red-600"
              onClick={() => startTransition(() => disconnectGoodreadsSession())}
            >
              Oublier la session
            </button>
          </>
        )}
      </div>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
