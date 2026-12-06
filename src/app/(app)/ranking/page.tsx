import Link from "next/link";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { dailyTotals, dayKey, durationLabel, periodBounds, shiftDay } from "@/lib/readingTime";
import { rankingCircle } from "@/lib/socialAdapter";
import { toggleRank } from "../stats/actions";

export default async function Ranking() {
  const userId = (await auth())!.user.id;
  const profile = await db.gameProfile.findUnique({ where: { userId } });
  const enabled = profile?.enabled !== false, joined = enabled && profile?.rankOptIn === true;
  const circle = joined ? await rankingCircle(userId) : [];
  const { start, end } = periodBounds(dayKey(new Date()), "week");
  const sessions = circle.length ? await db.readingSession.findMany({ where: { userId: { in: circle.map(p=>p.id) }, localDay: { gte: shiftDay(start,-1), lte: end } } }) : [];
  const ranked = circle.map(p => ({ id: p.id, name: p.id === userId ? "Moi" : p.handle ?? p.name ?? "Ami",
    seconds: [...dailyTotals(sessions.filter(s=>s.userId===p.id))].reduce((sum,[day,t]) =>
      sum + (day >= start && day <= end ? Math.min(43200,t.manual+t.timer) : 0),0),
  })).sort((a,b)=> b.seconds-a.seconds || a.name.localeCompare(b.name,"fr"));
  return <div className="mx-auto max-w-2xl space-y-5"><Link href="/stats" className="inline-flex min-h-11 items-center text-accent">← Mes progrès</Link>
    <h1 className="font-serif text-4xl">Classement entre amis</h1><section className="rounded-3xl border border-border bg-surface p-5">
    <h2 className="font-serif text-2xl">Temps de lecture cette semaine</h2><p className="my-3 text-muted">Seuls vos amis qui participent peuvent voir votre temps de lecture.</p>
    {joined && <ol className="my-4 divide-y divide-border">{ranked.map(p=><li key={p.id} className="flex gap-4 py-3"><span className="text-muted">{ranked.findIndex(r=>r.seconds===p.seconds)+1}</span><span className="flex-1 font-medium">{p.name}</span>{durationLabel(p.seconds)}</li>)}</ol>}
    {enabled ? <form action={toggleRank}><input type="hidden" name="enable" value={joined ? "no" : "yes"}/><button className="min-h-11 rounded-full bg-accent px-5 font-semibold text-accent-foreground">{joined ? "Quitter le classement" : "Participer au classement"}</button></form> : <p>Activez la gamification dans Mes progrès pour participer.</p>}</section></div>;
}
