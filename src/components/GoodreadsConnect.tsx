"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setGoodreadsAccount, setGoodreadsWrite } from "@/app/actions";
import { AUTOSYNC_KEY, autoSyncEnabled } from "@/lib/goodreadsPopup";
import { buildBookmarklet, buildRecorder } from "@/lib/bookmarklet";
import { GoodreadsDirect } from "./GoodreadsDirect";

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

function ProfileLink({ id }: { id: string }) {
  return (
    <a href={`https://www.goodreads.com/user/show/${id}`} target="_blank" rel="noreferrer" className="underline">
      n° {id}
    </a>
  );
}

/** Seules les étagères du compte confirmé ici sont importées. */
function Account({ id, confirmed }: { id: string | null; confirmed: boolean }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  const save = (input: string) =>
    startTransition(async () => {
      setError((await setGoodreadsAccount(input)).error ?? null);
      setValue("");
    });

  return (
    <div className="space-y-2 rounded-xl border border-border bg-surface p-4 text-sm">
      <p className="font-medium">Votre compte Goodreads</p>
      {id && confirmed ? (
        <p className="text-muted">
          Seules les étagères du compte <ProfileLink id={id} /> sont importées.{" "}
          <button onClick={() => save("")} disabled={busy} className="underline hover:text-danger">
            Ce n&apos;est pas mon compte
          </button>
        </p>
      ) : (
        <>
          <p className="text-muted">Aucune étagère n&apos;est importée tant que vous n&apos;avez pas confirmé votre compte.</p>
          {id && (
            <p className="flex flex-wrap items-center gap-2">
              <span>
                Compte repéré: <ProfileLink id={id} />
              </span>
              <button onClick={() => save(id)} disabled={busy} className="rounded-lg border border-border px-3 py-1.5">
                C&apos;est le mien
              </button>
            </p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save(value);
            }}
            className="flex flex-wrap gap-2"
          >
            <input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              aria-label="Adresse de votre profil Goodreads"
              placeholder="Adresse de votre profil Goodreads"
              className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-base"
            />
            <button disabled={busy || !value.trim()} className="min-h-11 rounded-lg border border-border px-3 py-1.5 disabled:opacity-50">
              Enregistrer
            </button>
          </form>
        </>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** Connexion à Goodreads via des favoris à lancer depuis goodreads.com (où vous êtes déjà connecté). */
export function GoodreadsConnect({
  status,
  lastSyncAt,
  initialToken,
  writeEnabled,
  accountId,
  accountConfirmed,
  sessionSavedAt,
  sessionExpired,
}: {
  status: string;
  lastSyncAt: string | null;
  initialToken: string | null;
  writeEnabled: boolean;
  accountId: string | null;
  accountConfirmed: boolean;
  sessionSavedAt: string | null;
  sessionExpired: boolean;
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
          {status === "connected"
            ? "connecté"
            : status === "token-issued"
              ? "jeton créé, pas encore testé"
              : status === "session-expired"
                ? "session Goodreads à renvoyer"
                : "non connecté"}
        </strong>
        {lastSyncAt && ` · dernier contact ${new Date(lastSyncAt).toLocaleString("fr-FR")}`}
      </p>

      <p className="text-sm text-muted">
        Générez un jeton personnel une première fois (en régénérer un invalide les connexions déjà faites).
      </p>

      <div className="flex flex-wrap gap-3">
        <button onClick={generate} className="min-h-11 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground">
          {status === "disconnected" ? "Générer un jeton" : "Générer un nouveau jeton"}
        </button>
        {status !== "disconnected" && (
          <button onClick={revoke} className="rounded-lg border border-border px-4 py-2 text-sm hover:text-danger">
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
                Désactivé par défaut. Quand il est activé, un changement de statut ou de note fait dans BetterRead est
                appliqué à votre compte Goodreads (avec la connexion directe, la progression aussi, visible dans votre fil
                Goodreads). Noter un livre non classé peut le ranger dans « Lus » chez Goodreads. Le désactiver vide la file.
              </span>
            </span>
          </label>
        </div>
      )}

      {status !== "disconnected" && <Account id={accountId} confirmed={accountConfirmed} />}

      {token && <GoodreadsDirect token={token} savedAt={sessionSavedAt} expired={sessionExpired} />}

      {token && !sessionSavedAt && (
        <details>
          <summary className="cursor-pointer text-sm text-muted">
            Sans confier la session au serveur: script ou favori dans votre navigateur
          </summary>
          <div className="mt-3 space-y-4">
            <AutoSync />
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
          </div>
        </details>
      )}

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
