import { BADGES, badgeProgress, type BadgeCounters } from "@/lib/game/badges";

function BadgeIcon({ earned }: { earned: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="1.8">
      <circle cx="12" cy="9" r="6" fill={earned ? "currentColor" : "none"} fillOpacity={earned ? 0.15 : 0} />
      <path d="M8.5 14 7 21l5-2.5 5 2.5-1.5-7" />
      {earned && <path d="m9.5 9 1.8 1.8 3.4-3.6" />}
    </svg>
  );
}

const date = (day: string) => new Date(day + "T12:00:00Z").toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });

/** Galerie des 21 badges: obtenu = nom + date; sinon condition en clair et progression. */
export function BadgeGrid({ earned, counters }: { earned: { code: string; day: string }[]; counters: BadgeCounters }) {
  const when = new Map(earned.map((e) => [e.code, e.day]));
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {BADGES.map((b) => {
        const day = when.get(b.code);
        return (
          <li key={b.code} className={`flex min-h-16 items-start gap-2 rounded-2xl border p-3 ${day ? "border-accent bg-surface" : "border-border text-muted"}`}>
            <span className={day ? "text-accent" : ""}><BadgeIcon earned={!!day} /></span>
            <span className="min-w-0 text-sm">
              <span className={`block font-medium ${day ? "text-foreground" : ""}`}>{b.name}</span>
              <span className="sr-only">{day ? "Obtenu. " : "Pas encore obtenu. "}</span>
              {day ? <span className="block text-muted">{date(day)}</span> : (
                <>
                  <span className="block">{b.condition}</span>
                  <span className="block tabular-nums">{b.available === false ? "Bientôt disponible" : badgeProgress(b, counters)}</span>
                </>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
