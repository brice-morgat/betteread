"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { saveSession } from "@/lib/offlineClient";
import { durationLabel } from "@/lib/readingTime";
import { Sheet } from "./Sheet";

type Timer = { id: string; start: number; last: number; pause: number | null; pausedMs: number; book: string };
const elapsed = (t: Timer, now: number) => Math.max(0, Math.floor(((t.pause ?? now) - t.start - t.pausedMs) / 1000));
const button = "inline-flex min-h-11 items-center justify-center rounded-full border border-border px-4 font-medium";
const primary = "inline-flex min-h-11 items-center justify-center rounded-full bg-accent px-5 font-semibold text-accent-foreground";
const field = "mt-1 block min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base";
const localInput = (ts: number) => new Date(ts - new Date(ts).getTimezoneOffset() * 60000).toISOString().slice(0,16);

export function ReadingTimer({ userId, books }: { userId: string; books: { id: string; title: string }[] }) {
  const router = useRouter();
  const key = "br:timer:v1:" + userId;
  const [timer, setTimer] = useState<Timer | null>(null);
  const [now, setNow] = useState(0);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<"manual" | "finish" | "forgot" | null>(null);
  const [book, setBook] = useState("");
  const [minutes, setMinutes] = useState("30");
  const [date, setDate] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const manualId = useRef("");
  function persist(t: Timer | null) {
    if (t) localStorage.setItem(key, JSON.stringify(t));
    else localStorage.removeItem(key);
    setNow(Date.now()); setTimer(t);
  }
  useEffect(() => {
    function restore() {
      let t: Timer | null = null;
      try { t = JSON.parse(localStorage.getItem(key) ?? "null"); } catch {}
      if (t && (!Number.isFinite(t.start) || !Number.isFinite(t.last) || !t.id)) t = null;
      setTimer(t); setNow(Date.now()); setReady(true);
      if (t && t.pause === null && Date.now() - t.last > 600000) setMode("forgot");
    }
    restore();
    function visible() { if (!document.hidden) restore(); }
    window.addEventListener("storage", restore);
    document.addEventListener("visibilitychange", visible);
    return () => { window.removeEventListener("storage", restore); document.removeEventListener("visibilitychange", visible); };
  }, [key]);
  useEffect(() => {
    if (!timer || timer.pause !== null || mode) return;
    const interval = setInterval(() => {
      if (document.hidden) return;
      const at = Date.now(); setNow(at);
      if (at - timer.last > 600000) { setMode("forgot"); return; }
      if (at - timer.last >= 30000) {
        const updated = { ...timer, last: at };
        localStorage.setItem(key, JSON.stringify(updated)); setTimer(updated);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [timer, mode, key]);
  function finish(t: Timer, end: number) {
    const stopped = { ...t, pause: t.pause ?? end, last: end };
    persist(stopped);
    setBook(t.book); setMinutes(String(Math.min(240, Math.max(1, Math.floor(elapsed(t,end)/60)))));
    setError(""); setMode("finish");
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try {
      const durationSec = Number(minutes) * 60;
      const startedAt = mode === "finish" && timer ? new Date((timer.pause ?? Date.now()) - durationSec * 1000) : new Date(date);
      const result = await saveSession({ clientId: mode === "finish" && timer ? timer.id : manualId.current,
        startedAt: startedAt.toISOString(), durationSec, source: mode === "finish" ? "timer" : "manual", bookId: book || null,
      }, userId);
      if (!result.ok) { setError(result.error); return; }
      if (mode === "finish") persist(null);
      setMessage(result.queued ? "Séance conservée sur cet appareil en attendant la connexion." : durationLabel(result.data) + " de lecture enregistrées.");
      setMode(null); router.refresh();
    } catch { setError("Enregistrement impossible. Votre séance est conservée à l’écran."); }
    finally { setBusy(false); }
  }
  const seconds = timer ? elapsed(timer, now) : 0;
  const selectBook = <label className="block text-sm font-medium">Livre<select className={field} value={book} onChange={e => setBook(e.target.value)}>
    <option value="">Lecture libre</option>{books.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}</select></label>;
  return <section id="minuteur" className="scroll-mt-20 rounded-3xl border border-border bg-surface p-5 sm:p-7">
    <h2 className="font-serif text-2xl">Je lis</h2>
    {timer ? <><p className="mt-2 text-sm text-muted">{books.find(b => b.id === timer.book)?.title ?? "Lecture libre"} · {timer.pause !== null ? "En pause" : "En lecture"}</p>
      <p className="my-3 text-5xl font-medium tabular-nums" role="timer">{Math.floor(seconds / 3600) > 0 && Math.floor(seconds/3600) + " h "}{String(Math.floor(seconds/60)%60).padStart(2,"0")}:{String(seconds%60).padStart(2,"0")}</p>
      <div className="flex flex-wrap gap-2"><button className={button} onClick={() => {
        const at = Date.now();
        persist(timer.pause === null ? { ...timer, pause: at, last: at } : { ...timer, pausedMs: timer.pausedMs + at - timer.pause, pause: null, last: at });
      }}>{timer.pause === null ? "Pause" : "Reprendre"}</button><button className={primary} onClick={() => finish(timer, Date.now())}>Terminer</button></div></> :
      <div className="mt-3 space-y-4">{selectBook}<div className="flex flex-wrap gap-2"><button className={primary} disabled={!ready} onClick={() => {
        const at = Date.now(); persist({ id: crypto.randomUUID(), start: at, last: at, pause: null, pausedMs: 0, book }); setMessage("");
      }}>Démarrer</button><button className={button} onClick={() => {
        manualId.current = crypto.randomUUID(); setMinutes("30"); setDate(localInput(Date.now() - 1800000)); setError(""); setMode("manual");
      }}>Ajouter une séance</button></div></div>}
    <p role="status" className="mt-2 text-sm text-muted">{message}</p>
    <Sheet open={mode !== null} onClose={() => { if (!busy && mode !== "forgot") setMode(null); }} title={mode === "forgot" ? "Vous lisiez encore ?" : mode === "finish" ? "Bien lu !" : "Ajouter une séance"}>
      {mode === "forgot" && timer ? <div className="grid gap-3"><p>Le minuteur a continué en arrière-plan.</p><button className={primary} onClick={() => finish(timer,timer.last)}>Arrêter à ma dernière activité</button>
        {elapsed(timer,Date.now()) <= 14400 && <button className={button} onClick={() => finish(timer,Date.now())}>Jusqu’à maintenant</button>}
        <button className={button} onClick={() => finish(timer,timer.last)}>Ajuster la durée</button></div> :
      <form className="grid gap-4" onSubmit={submit}>{selectBook}
        {mode === "manual" && <label>Début de la séance<input required type="datetime-local" value={date} onChange={e => setDate(e.target.value)} className={field}/></label>}
        <label>Durée en minutes<input required type="number" min="1" max="240" value={minutes} onChange={e => setMinutes(e.target.value)} className={field}/></label>
        <div className="flex flex-wrap gap-2">{[15,30,45,60].map(n => <button type="button" className={button} key={n} onClick={() => setMinutes(String(n))}>{n} min</button>)}</div>
        {error && <p role="alert" className="text-danger">{error}</p>}
        <button disabled={busy} className={primary}>Enregistrer ma séance</button>
        {mode === "finish" && <button disabled={busy} type="button" className={button} onClick={() => { if (confirm("Abandonner cette séance ?")) { persist(null); setMode(null); } }}>Abandonner la séance</button>}
      </form>}
    </Sheet>
  </section>;
}
