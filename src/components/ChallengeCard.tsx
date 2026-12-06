import { archiveChallenge, removeChallenge, respondChallengeAction, retryChallengeAction } from "@/app/(app)/stats/actions";
import { GoalBar } from "@/components/GoalBar";
import { formatMetric, paceText } from "@/lib/game/challenges";
import type { ChallengeView } from "@/lib/game/gameDb";

const btn = "inline-flex min-h-11 items-center justify-center rounded-full border border-border px-4 text-sm font-medium";
const date = (day: string) => new Date(day + "T12:00:00Z").toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

function Act({ action, id, label, name, value, primary }: { action: (f: FormData) => Promise<void>; id: string; label: string; name?: string; value?: string; primary?: boolean }) {
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      {name && <input type="hidden" name={name} value={value} />}
      <button className={primary ? `${btn} border-accent bg-accent text-accent-foreground` : btn}>{label}</button>
    </form>
  );
}

/** Un défi: barre, valeur en texte, ton neutre (« Pas cette fois », jamais de rouge), actions et mini-classement. */
export function ChallengeCard({ c }: { c: ChallengeView }) {
  const p = c.progress;
  const invited = c.status === "invited";
  return (
    <article className="rounded-2xl border border-border p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="min-w-0 break-words font-semibold">{c.title}</h3>
        <p className="text-sm text-muted">{date(c.startDay)} au {date(c.endDay)}{c.scope === "friends" ? " · entre amis" : ""}</p>
      </div>
      {!invited && (
        <>
          <p className="mt-2 text-sm tabular-nums">
            {formatMetric(c.metric, p.value, c.dailyMin)} sur {formatMetric(c.metric, c.target, c.dailyMin)} · {p.percent} %
          </p>
          <div className="mt-2"><GoalBar percent={p.percent} barPercent={p.barPercent} label={c.title} /></div>
          <p className="mt-2 text-sm text-muted">
            {p.state === "succeeded" ? "✓ " : ""}{paceText(p, c.metric)}
            {p.state === "active" && p.daysLeft > 0 ? ` · ${p.daysLeft} jour${p.daysLeft > 1 ? "s" : ""} restant${p.daysLeft > 1 ? "s" : ""}` : ""}
          </p>
        </>
      )}
      {c.members.length > 1 && (
        <ol className="mt-3 divide-y divide-border rounded-xl border border-border text-sm" aria-label="Participants">
          {c.members.map((m, i) => (
            <li key={i} className={`flex justify-between gap-3 px-3 py-2 ${m.me ? "font-semibold" : ""}`}>
              <span className="min-w-0 break-words">{m.alias}{m.status === "invited" ? " (invité)" : ""}</span>
              <span className="shrink-0 tabular-nums text-muted">{m.done ? "Réussi" : m.percent === null ? (m.status === "invited" ? "–" : "Progression masquée") : `${m.percent} %`}</span>
            </li>
          ))}
        </ol>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {invited ? (
          <>
            <Act action={respondChallengeAction} id={c.id} name="action" value="accept" label="Accepter le défi" primary />
            <Act action={respondChallengeAction} id={c.id} name="action" value="decline" label="Refuser" />
          </>
        ) : c.owner ? (
          <>
            {p.state === "missed" && <Act action={retryChallengeAction} id={c.id} label="Réessayer" primary />}
            <Act action={archiveChallenge} id={c.id} label="Archiver" />
            <Act action={removeChallenge} id={c.id} label="Supprimer" />
          </>
        ) : (
          <Act action={respondChallengeAction} id={c.id} name="action" value="leave" label="Quitter le défi" />
        )}
      </div>
    </article>
  );
}
