import Link from "next/link";
import { auth, signOut } from "@/auth";
import { GoodreadsConnect } from "@/components/GoodreadsConnect";
import { GoodreadsTransfer } from "@/components/GoodreadsTransfer";
import { LangToggle } from "@/components/LangToggle";
import { PushNotifications } from "@/components/PushNotifications";
import { SyncState } from "@/components/SyncState";
import { ThemePicker } from "@/components/ThemePicker";
import { getAccent, getTheme } from "@/lib/theme";
import { db } from "@/lib/db";
import { loadSession } from "@/lib/goodreadsSession";
import { getLang } from "@/lib/lang";
import { syncState } from "@/lib/syncState";
import { currentSyncToken } from "@/lib/syncToken";
import { getProfile } from "@/lib/game/gameDb";
import { toggleGame } from "../stats/actions";

export default async function SettingsPage() {
  const session = await auth();
  const [lang, theme, accent, link, syncToken, sync, stored, game] = await Promise.all([
    getLang(),
    getTheme(),
    getAccent(),
    db.syncLink.findUnique({
      where: { userId_provider: { userId: session!.user.id, provider: "goodreads" } },
    }),
    currentSyncToken(session!.user.id),
    syncState(session!.user.id),
    loadSession(session!.user.id),
    getProfile(session!.user.id),
  ]);

  return (
    <>
      <h1 className="font-serif text-3xl font-semibold">Réglages</h1>

      <nav aria-label="Mon espace" className="mt-5 grid gap-2 sm:grid-cols-3">
        {[["/profile", "Mon profil"], ["/friends", "Mes amis"], ["/stats", "Mes statistiques"]].map(([href, label]) => (
          <Link key={href} href={href} className="flex min-h-12 items-center justify-between rounded-xl border border-border bg-surface px-4 font-medium">{label}<span aria-hidden className="text-accent">›</span></Link>
        ))}
      </nav>

      <section className="mt-8">
        <h2 className="mb-1 font-medium">Apparence</h2>
        <ThemePicker theme={theme} accent={accent} />
      </section>

      <section className="mt-8">
        <h2 className="mb-1 font-medium">Langue des livres</h2>
        <p className="mb-3 text-sm text-muted">
          En français, la recherche et les suggestions se limitent aux éditions françaises.
        </p>
        <LangToggle lang={lang} />
      </section>

      <section className="mt-8">
        <h2 className="mb-1 font-medium">Notifications</h2>
        <div className="mt-3">
          <PushNotifications publicKey={process.env.VAPID_PUBLIC_KEY ?? null} />
        </div>
      </section>

      <section className="mt-8" id="gamification">
        <h2 className="mb-1 font-medium">Lecture et progression</h2>
        <form action={toggleGame} className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4">
          <input type="hidden" name="enable" value={game.enabled ? "no" : "yes"} />
          <span className="text-sm">Masquer la gamification <span className="block text-muted">XP, niveaux, badges et classement. L’XP reste comptée en silence.</span></span>
          <button role="switch" aria-checked={!game.enabled} aria-label="Masquer la gamification" className={`relative h-11 w-16 shrink-0 rounded-full border border-border ${game.enabled ? "bg-background" : "bg-accent"}`}>
            <span aria-hidden className={`absolute top-1.5 h-7 w-7 rounded-full bg-surface shadow transition-[left] motion-reduce:transition-none ${game.enabled ? "left-1.5" : "left-7"}`} />
          </button>
        </form>
      </section>

      <details className="mt-8 rounded-xl border border-border bg-surface p-4" id="goodreads">
        <summary className="min-h-11 cursor-pointer py-2 font-serif text-xl font-semibold">Goodreads</summary>
        <GoodreadsConnect
          status={link?.tokenHash ? link.status : "disconnected"}
          lastSyncAt={link?.lastSyncAt?.toISOString() ?? null}
          initialToken={syncToken}
          writeEnabled={link?.tokenHash ? link.writeEnabled : false}
          accountId={link?.goodreadsUserId ?? null}
          accountConfirmed={link?.goodreadsUserConfirmed ?? false}
          sessionSavedAt={stored?.savedAt ?? null}
          sessionExpired={link?.status === "session-expired"}
        />
        {(link?.tokenHash || sync.ops.length > 0 || sync.conflicts.length > 0) && (
          <div className="mt-8">
            <h3 className="mb-3 font-medium">État de la synchro</h3>
            <SyncState {...sync} writeEnabled={!!link?.tokenHash && link.writeEnabled} direct={!!stored} />
          </div>
        )}
        <details className="mt-8">
          <summary className="min-h-11 cursor-pointer py-3 text-sm text-muted">Avancé: import et export par fichier CSV</summary>
          <div className="mt-4">
            <GoodreadsTransfer />
          </div>
        </details>
      </details>

      <form
        className="mt-10"
        action={async () => {
          "use server";
          await signOut({ redirectTo: "/login" });
        }}
      >
        <button className="min-h-11 rounded-lg border border-border bg-surface px-4 py-2 text-sm">Se déconnecter</button>
      </form>
    </>
  );
}
