import Link from "next/link";
import { auth } from "@/auth";
import { getLeaderboard, getProfile, type BoardRow } from "@/lib/game/gameDb";
import { CRITERIA, CRITERION_LABELS, rankLabel, type Criterion } from "@/lib/game/leaderboard";
import { localDayKey, periodLabel, shiftPeriod, type RankPeriod } from "@/lib/game/periods";
import { durationLabel } from "@/lib/readingTime";
import { toggleRank } from "../stats/actions";

const PERIODS: [RankPeriod, string][] = [["week", "Semaine"], ["month", "Mois"], ["year", "Année"], ["all", "Toujours"]];
const chip = (on: boolean) => `inline-flex min-h-11 items-center rounded-xl px-3 text-sm ${on ? "bg-surface font-semibold shadow-sm" : "text-muted"}`;
const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;

function format(c: Criterion, v: number) {
  if (c === "time") return v < 60 ? "0 min" : durationLabel(v);
  if (c === "books") return plural(v, "livre");
  if (c === "pages") return plural(v, "page");
  return `${v.toLocaleString("fr-FR")} XP`;
}

export default async function Ranking({ searchParams }: { searchParams: Promise<{ critere?: string; periode?: string; ancre?: string }> }) {
  const userId = (await auth())!.user.id;
  const profile = await getProfile(userId);
  const q = await searchParams;
  const criterion = (CRITERIA as readonly string[]).includes(q.critere ?? "") ? (q.critere as Criterion) : "time";
  const kind = PERIODS.some(([k]) => k === q.periode) ? (q.periode as RankPeriod) : "week";
  const today = localDayKey(new Date());
  const anchor = q.ancre && /^\d{4}-\d{2}-\d{2}$/.test(q.ancre) && q.ancre <= today ? q.ancre : today;
  const href = (p: { c?: Criterion; k?: RankPeriod; a?: string }) =>
    `/ranking?critere=${p.c ?? criterion}&periode=${p.k ?? kind}${(p.a ?? anchor) !== today && (p.k ?? kind) !== "all" ? `&ancre=${p.a ?? anchor}` : ""}`;
  const board = profile.rankOptIn ? await getLeaderboard(userId, criterion, kind, anchor) : null;
  const podium = board ? board.rows.filter((r) => r.rank !== null && r.rank <= 3).slice(0, 3) : [];
  const next = kind === "all" ? null : shiftPeriod(kind, anchor, 1);
  const unit = kind === "week" ? "cette semaine" : kind === "month" ? "ce mois-ci" : kind === "year" ? "cette année" : "pour l'instant";

  const optin = (
    <form action={toggleRank}>
      <input type="hidden" name="enable" value={profile.rankOptIn ? "no" : "yes"} />
      <button className={profile.rankOptIn ? "min-h-11 rounded-full border border-border px-5 text-sm font-medium" : "min-h-12 rounded-full bg-accent px-5 font-semibold text-accent-foreground"}>
        {profile.rankOptIn ? "Quitter le classement" : "Participer au classement"}
      </button>
    </form>
  );

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-4">
      <Link href="/stats" className="inline-flex min-h-11 items-center text-accent">← Mes progrès</Link>
      <h1 className="font-serif text-4xl">Classement entre amis</h1>
      {!profile.enabled ? (
        <section className="rounded-3xl border border-border bg-surface p-5">
          <p>La gamification est masquée. Réactivez-la dans Mes progrès ou les réglages pour participer au classement.</p>
        </section>
      ) : !board ? (
        <section className="space-y-3 rounded-3xl border border-border bg-surface p-5">
          <h2 className="font-serif text-2xl">Comparer vos lectures</h2>
          <p className="text-muted">Le classement est privé: seuls vos amis qui y participent aussi vous voient, sous votre pseudo. Votre email n’est jamais affiché. Vous pouvez le quitter à tout moment.</p>
          {optin}
        </section>
      ) : (
        <>
          <nav aria-label="Critère" className="flex flex-wrap rounded-2xl bg-background p-1">
            {board.criteria.map((c) => <Link key={c} href={href({ c })} aria-current={c === criterion ? "page" : undefined} className={chip(c === criterion)}>{CRITERION_LABELS[c]}</Link>)}
          </nav>
          <nav aria-label="Période" className="flex flex-wrap rounded-2xl bg-background p-1">
            {PERIODS.map(([k, label]) => <Link key={k} href={href({ k, a: today })} aria-current={k === kind ? "page" : undefined} className={chip(k === kind)}>{label}</Link>)}
          </nav>
          <div className="flex items-center justify-between gap-2">
            {kind !== "all" ? <Link className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-border" href={href({ a: shiftPeriod(kind, anchor, -1) })} aria-label="Période précédente">‹</Link> : <span />}
            <p className="text-center text-sm font-medium">{periodLabel(kind, anchor)}</p>
            {next && next <= today ? <Link className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-border" href={href({ a: next })} aria-label="Période suivante">›</Link> : <span className="min-w-11" />}
          </div>
          {board.total <= 1 ? (
            <p className="rounded-3xl border border-border bg-surface p-5">Invitez un ami pour comparer vos lectures. <Link href="/friends" className="text-accent underline">Mes amis</Link></p>
          ) : board.rows.every((r) => r.rank === null) ? (
            <p className="rounded-3xl border border-border bg-surface p-5 text-muted">Personne n’a lu {unit} pour l’instant.</p>
          ) : (
            <>
              {podium.length > 0 && (
                <ol aria-label="Podium" className="grid grid-cols-3 items-end gap-2">
                  {podium.map((r, i) => (
                    <li key={r.key} className="flex flex-col items-center justify-end rounded-2xl border border-border bg-surface p-2 text-center" style={{ minHeight: `${[7, 6, 5][i]}rem` }}>
                      <span className="font-serif text-2xl">{r.rank}</span>
                      <span className={`w-full break-words text-sm ${r.me ? "font-semibold" : ""}`}>{r.alias}{r.me ? " (moi)" : ""}</span>
                      <span className="text-xs tabular-nums text-muted">{format(criterion, r.value)}{r.tie ? " · ex æquo" : ""}</span>
                    </li>
                  ))}
                </ol>
              )}
              <ol aria-label="Classement" className="divide-y divide-border rounded-3xl border border-border bg-surface">
                {board.rows.map((r: BoardRow) => (
                  <li key={r.key} className={`flex min-h-12 items-center gap-3 px-4 py-2 ${r.gapBefore ? "border-t-4" : ""} ${r.me ? "font-semibold" : ""}`}>
                    <span className="w-24 shrink-0 text-sm text-muted">{r.rank === null ? "Pas encore" : rankLabel(r)}</span>
                    <span className="min-w-0 flex-1 break-words">{r.alias}{r.me ? " (moi)" : ""}</span>
                    <span className="shrink-0 tabular-nums">{format(criterion, r.value)}</span>
                  </li>
                ))}
              </ol>
            </>
          )}
          {board.me && (
            <p role="status" className="sticky bottom-[calc(3.5rem+var(--safe-b)+0.5rem)] z-10 flex min-h-12 items-center justify-between gap-3 rounded-2xl border-2 border-accent bg-surface px-4 py-2 shadow-sm md:bottom-2">
              <span>{board.me.rank === null ? `Pas encore de lecture ${unit}` : `Tu es ${rankLabel(board.me)} sur ${board.total}`}</span>
              <span className="tabular-nums">{format(criterion, board.me.value)}</span>
            </p>
          )}
          <p className="text-sm text-muted">Temps: minuteur et saisies récentes seulement (sans les estimations). Livres: terminés dans l’appli.</p>
          {optin}
        </>
      )}
    </div>
  );
}
