"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setGoodreadsWrite } from "@/app/actions";
import { AUTOSYNC_KEY, autoSyncEnabled } from "@/lib/goodreadsPopup";
import { buildBookmarklet, buildRecorder } from "@/lib/bookmarklet";

/** Un favori à glisser dans la barre, ou à copier à la main (obligatoire sur téléphone). */
function BookmarkletLink({ href, label, hint }: { href: string; label: string; hint: string }) {
  const ref = useRef<HTMLAnchorElement>(null);
  const [copied, setCopied] = useState(false);

  // React refuse les href "javascript:": on l'applique directement sur l'élément.
  useEffect(() => {
    ref.current?.setAttribute("href", href);
  }, [href]);

  return (
    <div className="space-y-2">
      <p className="text-muted">{hint}</p>
      <div className="flex flex-wrap items-center gap-3">
        <a
          ref={ref}
          href="#"
          onClick={(e) => e.preventDefault()}
          className="rounded-md bg-accent px-3 py-1 font-medium text-accent-foreground"
        >
          {label}
        </a>
        <button
          onClick={async () => {
            await navigator.clipboard.writeText(decodeURIComponent(href));
            setCopied(true);
          }}
          className="rounded-lg border border-border px-3 py-1.5 hover:border-accent"
        >
          {copied ? "Code copié ✓" : "Copier le code du favori"}
        </button>
      </div>
    </div>
  );
}

/** Envoi automatique: un script installé une fois, qui ferme lui-même la fenêtre Goodreads ouverte par BetterRead. */
function AutoSync() {
  const [on, setOn] = useState(false);
  useEffect(() => setOn(autoSyncEnabled()), []);

  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface p-4 text-sm">
      <p className="font-medium">Envoi automatique (sans cliquer le favori)</p>
      <ol className="list-decimal space-y-1 pl-5 text-muted">
        <li>
          Installez une extension de scripts: <strong>Tampermonkey</strong> (Chrome, Edge, Firefox) ou{" "}
          <strong>Userscripts</strong> (Safari iPhone/iPad). Sur Android, Firefox avec Tampermonkey.
        </li>
        <li>
          Installez le script BetterRead:{" "}
          <a
            href="/api/sync/goodreads/betterread.user.js"
            target="_blank"
            className="rounded-md bg-accent px-3 py-1 font-medium text-accent-foreground"
          >
            Installer le script
          </a>{" "}
          (il contient votre jeton personnel: ne le partagez pas).
        </li>
        <li>Cochez ci-dessous sur chaque appareil où vous l&apos;avez installé.</li>
      </ol>
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => {
            localStorage.setItem(AUTOSYNC_KEY, e.target.checked ? "1" : "0");
            setOn(e.target.checked);
          }}
          className="mt-1"
        />
        <span>
          <strong>Le script est installé sur cet appareil</strong>
          <span className="block text-muted">
            Après chaque changement de statut, BetterRead ouvre brièvement une fenêtre Goodreads. Le script y envoie le
            changement puis la ferme. Autorisez les fenêtres surgissantes pour ce site si votre navigateur les bloque.
          </span>
        </span>
      </label>
    </div>
  );
}

/** Connexion à Goodreads via des favoris à lancer depuis goodreads.com (où vous êtes déjà connecté). */
export function GoodreadsConnect({
  status,
  lastSyncAt,
  initialToken,
  writeEnabled,
  pendingOps,
  failedOps,
}: {
  status: string;
  lastSyncAt: string | null;
  initialToken: string | null;
  writeEnabled: boolean;
  pendingOps: number;
  failedOps: number;
}) {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(initialToken);
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  async function generate() {
    setError(null);
    const res = await fetch("/api/sync/goodreads/token", { method: "POST" });
    if (!res.ok) return setError("Impossible de générer le jeton.");
    setToken((await res.json()).token);
    router.refresh();
  }

  async function revoke() {
    await fetch("/api/sync/goodreads/token", { method: "DELETE" });
    setToken(null);
    router.refresh();
  }

  const origin = typeof window === "undefined" ? "" : window.location.origin;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        État:{" "}
        <strong className="text-foreground">
          {status === "connected" ? "connecté" : status === "token-issued" ? "jeton créé, pas encore testé" : "non connecté"}
        </strong>
        {lastSyncAt && ` · dernier contact ${new Date(lastSyncAt).toLocaleString("fr-FR")}`}
      </p>

      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
        <li>Générez un jeton personnel une première fois (en régénérer un invalide les favoris déjà créés).</li>
        <li>Ajoutez les favoris ci-dessous à votre navigateur. Ils restent affichés ici: pas besoin de régénérer pour les retrouver.</li>
        <li>Sur goodreads.com (connecté), touchez « Synchroniser » sur une fiche livre ou une étagère.</li>
      </ol>

      <div className="flex flex-wrap gap-3">
        <button onClick={generate} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground">
          {status === "disconnected" ? "Générer un jeton" : "Générer un nouveau jeton"}
        </button>
        {status !== "disconnected" && (
          <button onClick={revoke} className="rounded-lg border border-border px-4 py-2 text-sm hover:text-red-600">
            Déconnecter
          </button>
        )}
      </div>

      {status !== "disconnected" && (
        <div className="space-y-2 rounded-xl border border-border bg-surface p-4 text-sm">
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              checked={writeEnabled}
              onChange={(e) => startTransition(() => setGoodreadsWrite(e.target.checked))}
              className="mt-1"
            />
            <span>
              <strong>Envoyer mes changements vers Goodreads</strong>
              <span className="block text-muted">
                Désactivé par défaut. Quand il est activé, un changement de statut fait dans BetterRead est mis en file, puis
                appliqué à votre compte Goodreads au prochain clic sur le favori « Synchroniser ». Le désactiver vide la file.
              </span>
            </span>
          </label>
          {writeEnabled && (
            <p className="text-muted">
              En attente: <strong className="text-foreground">{pendingOps}</strong>
              {failedOps > 0 && (
                <>
                  {" "}
                  · refusés par Goodreads: <strong className="text-red-600">{failedOps}</strong>
                </>
              )}
            </p>
          )}
        </div>
      )}

      {token && <AutoSync />}

      {token && (
        <div className="space-y-5 rounded-xl border border-border bg-surface p-4 text-sm">
          <BookmarkletLink
            href={buildBookmarklet(origin, token)}
            label="Synchroniser BetterRead"
            hint="Envoie la page Goodreads ouverte (fiche livre, étagère…) à BetterRead. Sur ordinateur: glissez ce lien dans la barre de favoris."
          />
          <BookmarkletLink
            href={buildRecorder(origin, token)}
            label="Enregistreur BetterRead"
            hint="Outil de mise au point: 1er clic = démarrer, faites une action sur Goodreads (changer d'étagère, noter), 2e clic = envoyer. Sert à apprendre comment écrire sur votre compte."
          />
          <p className="text-muted">
            Sur téléphone (Safari): créez un favori quelconque, puis modifiez son adresse en collant le code copié.
          </p>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
