import { addChallenge, launchSuggestion } from "@/app/(app)/stats/actions";
import { METRICS, METRIC_LABELS, MAX_MEMBERS, type Suggestion } from "@/lib/game/challenges";

const btn = "inline-flex min-h-12 items-center justify-center rounded-full px-5 text-sm font-semibold";
const input = "mt-1 block min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base";

/** Suggestions en un appui, puis formulaire « Créer le mien » (défi personnel ou entre amis). */
export function ChallengeCreate({ suggestions, friends }: { suggestions: Suggestion[]; friends: { id: string; label: string }[] }) {
  return (
    <div className="space-y-4">
      <ul className="grid gap-2 sm:grid-cols-2">
        {suggestions.map((s) => (
          <li key={s.key} className="flex items-center justify-between gap-3 rounded-2xl border border-border p-3">
            <span className="min-w-0 text-sm"><span className="block font-medium">{s.title}</span><span className="text-muted">{s.blurb}</span></span>
            <form action={launchSuggestion}>
              <input type="hidden" name="key" value={s.key} />
              <button className={`${btn} bg-accent text-accent-foreground`} aria-label={`Lancer « ${s.title} »`}>Lancer</button>
            </form>
          </li>
        ))}
      </ul>
      <details className="rounded-2xl border border-border p-3">
        <summary className="flex min-h-11 cursor-pointer items-center font-medium">Créer le mien</summary>
        <form action={addChallenge} className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="text-sm">Type
            <select name="metric" className={input} defaultValue="minutes">
              {METRICS.map((m) => <option key={m} value={m}>{METRIC_LABELS[m]}{m === "minutes" ? " (minutes)" : m === "dayswithmin" ? " (jours avec un minimum)" : m === "streak" ? " (jours d’affilée)" : ""}</option>)}
            </select>
          </label>
          <label className="text-sm">Cible
            <input name="target" type="number" inputMode="numeric" min={1} max={100000} defaultValue={120} required className={input} />
          </label>
          <label className="text-sm">Minutes par jour <span className="text-muted">(type Jours seulement)</span>
            <input name="dailyMin" type="number" inputMode="numeric" min={5} max={600} defaultValue={20} className={input} />
          </label>
          <label className="text-sm">Période
            <select name="period" className={input} defaultValue="week">
              <option value="day">Aujourd’hui</option>
              <option value="week">Cette semaine</option>
              <option value="month">Ce mois-ci</option>
              <option value="year">Cette année</option>
              <option value="custom">Dates précises</option>
            </select>
          </label>
          <label className="text-sm">Début <span className="text-muted">(dates précises)</span>
            <input name="startDay" type="date" className={input} />
          </label>
          <label className="text-sm">Fin <span className="text-muted">(dates précises)</span>
            <input name="endDay" type="date" className={input} />
          </label>
          <label className="text-sm sm:col-span-2">Titre <span className="text-muted">(facultatif, généré sinon)</span>
            <input name="title" maxLength={80} className={input} />
          </label>
          {friends.length > 0 && (
            <fieldset className="sm:col-span-2">
              <legend className="text-sm">Inviter des amis <span className="text-muted">(jusqu’à {MAX_MEMBERS - 1}; chacun joue son défi)</span></legend>
              <div className="mt-1 flex flex-wrap gap-2">
                {friends.map((f) => (
                  <label key={f.id} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border px-3 text-sm">
                    <input type="checkbox" name="friend" value={f.id} className="h-5 w-5 accent-accent" />{f.label}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <button className={`${btn} border border-border sm:col-span-2`}>Créer le défi</button>
        </form>
      </details>
    </div>
  );
}
