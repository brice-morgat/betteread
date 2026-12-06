import Link from "next/link";
import { Prisma } from "@prisma/client";
import { auth } from "@/auth";
import { DeleteReadingSession } from "@/components/DeleteReadingSession";
import { ReadingTimer } from "@/components/ReadingTimer";
import { db } from "@/lib/db";
import { currentYear } from "@/lib/goals";
import { getGoalProgress, readCountsForYear } from "@/lib/goalsDb";
import { dailyTotals, dayKey, durationLabel, periodBounds, readingBreakdown, shiftDay } from "@/lib/readingTime";
import { ChallengeCard } from "@/components/ChallengeCard";
import { ChallengeCreate } from "@/components/ChallengeCreate";
import { GameSummary } from "@/components/GameSummary";
import { ReadingGoalCard } from "@/components/ReadingGoalCard";
import { SOFT_ACTIVE_WARNING, suggestions } from "@/lib/game/challenges";
import { getGameSummary, invitableFriends, listChallenges } from "@/lib/game/gameDb";
import { toggleGame } from "./actions";

const button = "inline-flex min-h-11 items-center justify-center rounded-full border border-border px-4 text-sm font-medium";
const panel = "rounded-3xl border border-border bg-surface p-5 sm:p-7";
const SESSIONS_PER_PAGE = 10;

async function loadReadingStats(userId: string) {
  // Un serveur démarré avant la génération du client peut encore utiliser l'ancien schéma.
  if (!db.readingSession || !db.gameProfile || !db.challenge) return null;
  try {
    const [rows, summary, challenges, friends] = await Promise.all([
      db.readingSession.findMany({ where: { userId }, orderBy: { startedAt: "desc" }, include: { book: { select: { title: true } } } }),
      getGameSummary(userId),
      listChallenges(userId),
      invitableFriends(userId),
    ]);
    return { rows, summary, challenges, friends };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2021", "P2022"].includes(error.code)) return null;
    throw error;
  }
}

export default async function Stats({ searchParams }: { searchParams: Promise<{ periode?: string; seances?: string; defi?: string }> }) {
  const userId = (await auth())!.user.id;
  const stats = await loadReadingStats(userId);
  if (!stats) {
    const year = currentYear();
    const { counted, undated } = await readCountsForYear(userId, year);
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <h1 className="font-serif text-4xl tracking-tight">Mes progrès</h1>
        <section className={panel} id="minuteur">
          <h2 className="font-serif text-2xl">Livres terminés en {year}</h2>
          <p className="my-3 font-serif text-5xl">{counted}</p>
          {undated > 0 && <p className="mb-3 text-sm text-muted">Livres lus sans date de fin renseignée · {undated}</p>}
          <p className="mb-4 text-muted">Le minuteur, les séances et les défis seront disponibles après la mise à jour de la base de données et le redémarrage du serveur.</p>
          <Link href="/lists#lus" className={button}>Voir mes livres lus</Link>
        </section>
      </div>
    );
  }
  const { rows, summary, challenges, friends } = stats;
  const year = currentYear();
  const [goal, goalCounts] = await Promise.all([getGoalProgress(userId, year), readCountsForYear(userId, year)]);
  const library = await db.book.findMany({
    where: { shelfItems: { some: { shelf: { userId } } } },
    orderBy: { title: "asc" },
    select: { id: true, title: true },
  });
  const { periode, seances, defi } = await searchParams;
  const period = periode === "day" || periode === "month" ? periode : "week";
  const pageCount = Math.max(1, Math.ceil(rows.length / SESSIONS_PER_PAGE));
  const requestedPage = Number(seances);
  const page = Number.isSafeInteger(requestedPage) ? Math.min(pageCount, Math.max(1, requestedPage)) : 1;
  const historyHref = (pageNumber: number) => `/stats?periode=${period}&seances=${pageNumber}#seances`;
  const today = dayKey(new Date()), range = periodBounds(today,period);
  const totals = dailyTotals(rows);
  const breakdown = readingBreakdown(rows, range);
  const seconds = (start: string, end: string) => [...totals].reduce((sum,[day,d]) => sum + (day >= start && day <= end ? d.seconds : 0), 0);
  const days = [];
  for (let d=range.start; d<=range.end; d=shiftDay(d,1)) days.push({ day: d, seconds: totals.get(d)?.seconds ?? 0 });
  const max = Math.max(60,...days.map(d => d.seconds));
  const game = summary.enabled;
  const live = challenges.filter(c => c.status === "invited" || c.progress.state === "active" || c.progress.state === "upcoming" || (c.progress.state === "succeeded" && c.endDay >= today));
  const ended = challenges.filter(c => !live.includes(c));
  const activeCount = live.filter(c => c.status === "accepted" && c.progress.state !== "succeeded").length;
  return <div className="mx-auto max-w-3xl space-y-5">
    <h1 className="font-serif text-4xl tracking-tight">Mes progrès</h1>
    <section className={panel}><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-sm font-semibold text-muted">Temps de lecture</h2>
      <nav aria-label="Période" className="flex flex-wrap rounded-2xl bg-background p-1">{([["day","Jour"],["week","Semaine"],["month","Mois"]] as const).map(([v,label]) =>
        <Link key={v} href={"/stats?periode="+v} aria-current={period === v ? "page" : undefined} className={"inline-flex min-h-11 items-center rounded-xl px-3 text-sm " + (period === v ? "bg-surface font-semibold shadow-sm" : "text-muted")}>{label}</Link>)}</nav></div>
      <p className="my-4 font-serif text-5xl">{durationLabel(seconds(range.start,range.end))}</p>
      {days.length > 1 && <div className="flex h-14 items-end gap-1" role="img" aria-label={days.filter(d=>d.seconds).map(d=>d.day+" : "+durationLabel(d.seconds)).join(", ") || "Aucune séance sur la période"}>{days.map(d=><div key={d.day} className={"flex-1 rounded-t "+(d.seconds ? "bg-accent" : "bg-border")} style={{height: Math.max(4,d.seconds/max*100)+"%"}} />)}</div>}
      {days.length > 1 && <details className="mt-2"><summary className="inline-flex min-h-11 cursor-pointer items-center text-sm text-muted">Voir sous forme de tableau</summary>
        <table className="mt-2 w-full text-sm"><caption className="sr-only">Temps de lecture par jour</caption><thead><tr><th scope="col" className="text-left font-medium">Jour</th><th scope="col" className="text-right font-medium">Temps</th></tr></thead>
        <tbody>{days.map(d=><tr key={d.day} className="border-t border-border"><th scope="row" className="py-1 text-left font-normal">{new Date(d.day+"T12:00:00Z").toLocaleDateString("fr-FR",{weekday:"short",day:"numeric",month:"short"})}</th><td className="py-1 text-right tabular-nums">{d.seconds ? durationLabel(d.seconds) : "0 min"}</td></tr>)}</tbody></table></details>}
      <div className="mt-5 border-t border-border pt-4">
        <h3 className="text-sm font-semibold">Détail des lectures</h3>
        {breakdown.length === 0 ? (
          <p className="mt-2 text-sm text-muted">Aucune lecture sur cette période.</p>
        ) : (
          <ul className="mt-1 divide-y divide-border">
            {breakdown.map(({ bookId, title, seconds }) => (
              <li key={bookId ?? "lecture-libre"} className="flex items-baseline justify-between gap-4 py-2.5 text-sm">
                <span className="min-w-0 break-words font-medium">{title}</span>
                <span className="shrink-0 tabular-nums text-muted">{seconds < 60 ? `${seconds} s` : durationLabel(seconds)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
    <ReadingTimer userId={userId} books={library}/>
    <section id="defis" className={panel}><h2 className="font-serif text-2xl">Mes défis</h2>
      {defi && <p role="status" className="mt-3 rounded-xl border border-border bg-background p-3 text-sm">{defi}</p>}
      <div className="mt-4 space-y-3">
        <ReadingGoalCard progress={goal} year={year} counts={goalCounts} />
        {live.map(c => <ChallengeCard key={c.id} c={c} />)}
      </div>
      {activeCount >= SOFT_ACTIVE_WARNING && <p className="mt-3 text-sm text-muted">{activeCount} défis en même temps, c’est déjà beaucoup.</p>}
      {ended.length > 0 && <details className="mt-4"><summary className="flex min-h-11 cursor-pointer items-center font-medium">Terminés ({ended.length})</summary>
        <div className="mt-2 space-y-3">{ended.slice(0, 20).map(c => <ChallengeCard key={c.id} c={c} />)}</div></details>}
      <h3 className="mb-2 mt-6 font-semibold">Nouveau défi</h3>
      <ChallengeCreate suggestions={suggestions(today)} friends={friends} />
    </section>
    <section id="seances" className={panel}>
      <h2 className="font-serif text-2xl">Historique des séances</h2>
      {rows.length === 0 ? <p className="mt-2 text-muted">Votre première séance apparaîtra ici.</p> : (
        <ul className="divide-y divide-border">
          {rows.slice((page - 1) * SESSIONS_PER_PAGE, page * SESSIONS_PER_PAGE).map((session) => {
            const title = session.book?.title ?? "Lecture libre";
            return (
              <li key={session.id} className="flex flex-wrap items-center justify-between gap-x-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="break-words font-medium">{title}</p>
                  <p className="text-sm text-muted">
                    {session.startedAt.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long", year: "numeric" })}
                    {" · "}{durationLabel(session.durationSec)}
                  </p>
                </div>
                <DeleteReadingSession id={session.id} userId={userId} title={title} />
              </li>
            );
          })}
        </ul>
      )}
      {pageCount > 1 && (
        <nav aria-label="Pages de l’historique" className="mt-3 flex flex-wrap items-center justify-between gap-2">
          {page > 1 && <Link className={button} href={historyHref(page - 1)}>Précédente</Link>}
          <span className="text-sm text-muted">Page {page} sur {pageCount}</span>
          {page < pageCount && <Link className={button} href={historyHref(page + 1)}>Suivante</Link>}
        </nav>
      )}
    </section>
    <section className={panel} aria-labelledby="jeu"><h2 id="jeu" className="sr-only">Niveau et badges</h2>
      {game ? <GameSummary summary={summary} /> : <p className="text-muted">Gamification masquée: l’XP continue d’être comptée en silence et réapparaîtra si vous la réactivez.</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        {game && <Link className={button} href="/ranking">Classement entre amis</Link>}
        <form action={toggleGame}><input type="hidden" name="enable" value={game ? "no" : "yes"}/><button className={button}>{game ? "Masquer la gamification" : "Afficher la gamification"}</button></form>
      </div></section>
  </div>;
}
