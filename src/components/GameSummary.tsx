import { BadgeGrid } from "@/components/BadgeGrid";
import { LevelBar } from "@/components/LevelBar";
import type { getGameSummary } from "@/lib/game/gameDb";
import { XP_RULES } from "@/lib/game/xp";

type Summary = Awaited<ReturnType<typeof getGameSummary>>;
const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;

/** Bloc autonome (niveau, série, badges, derniers gains, barème): réutilisable par la page profil du social. */
export function GameSummary({ summary }: { summary: Summary }) {
  const { level, streak, earned, counters, recent } = summary;
  return (
    <div className="space-y-5">
      <LevelBar level={level} />
      <p className="text-sm">
        {streak.alive && streak.current > 0
          ? <>Série: {plural(streak.current, "jour")} de lecture{streak.restUsed > 0 && <span className="text-muted"> (dont {plural(streak.restUsed, "jour")} de repos)</span>}.</>
          : "Nouvelle série à démarrer."}
        {streak.best > 0 && <span className="text-muted"> Ta meilleure: {plural(streak.best, "jour")}.</span>}
      </p>
      <details>
        <summary className="flex min-h-11 cursor-pointer items-center font-medium">Badges · {earned.length} sur 21</summary>
        <div className="mt-2"><BadgeGrid earned={earned} counters={counters} /></div>
      </details>
      {recent.length > 0 && (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center font-medium">Derniers gains</summary>
          <ul className="mt-1 divide-y divide-border text-sm">
            {recent.map((e) => (
              <li key={e.refKey} className="flex justify-between gap-3 py-2">
                <span className="min-w-0 break-words">{e.label}</span>
                <span className="shrink-0 tabular-nums text-muted">{e.xp < e.rawXp ? `+${e.xp} XP (plafond du jour)` : `+${e.xp} XP`}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      <details>
        <summary className="flex min-h-11 cursor-pointer items-center font-medium">Comment gagner de l’XP</summary>
        <ul className="mt-1 divide-y divide-border text-sm">
          {XP_RULES.map((r) => (
            <li key={r.label} className="py-2"><span className="font-medium">{r.label}</span> <span className="text-muted">· {r.xp} · {r.cap}</span></li>
          ))}
          <li className="py-2 text-muted">Au plus 200 XP par jour pour le temps, les pages, les chapitres et les notes. Un défi manqué ou une pause ne retire jamais d’XP.</li>
        </ul>
      </details>
    </div>
  );
}
