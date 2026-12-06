"use client";

import Link from "next/link";
import { useId, useState, useTransition } from "react";
import { removeReadingGoal, saveReadingGoal } from "@/app/actions";
import { GoalBar } from "@/components/GoalBar";
import { GOAL_MAX_TARGET, livres, paceLabel, progressText, type GoalProgress } from "@/lib/goals";

const INVALID = `Entrez un nombre de livres entre 1 et ${GOAL_MAX_TARGET}.`;
const OFFLINE = "Connexion requise pour modifier l'objectif.";

interface Props {
  progress: GoalProgress | null;
  year: number;
  compact?: boolean;
  /** Dernière année proposée par la navigation (année en cours + 1). */
  maxYear?: number;
  minYear?: number;
  /** Lectures de l'année quand il n'y a pas d'objectif. */
  counts?: { counted: number; undated: number };
}

export function ReadingGoalCard({ progress, year, compact, maxYear, minYear = 2000, counts }: Props) {
  const inputId = useId();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(progress?.target ?? ""));
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [pending, start] = useTransition();

  if (compact) {
    if (!progress) return null;
    return (
      <section aria-label={`Objectif ${progress.year}`} className="mb-8 rounded-xl border border-border bg-surface p-4">
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <h2 className="font-serif text-lg font-semibold">Objectif {progress.year}</h2>
          <p className="text-sm text-muted">{progressText(progress.read, progress.target)}</p>
        </div>
        <GoalBar
          percent={progress.percent}
          barPercent={progress.barPercent}
          label={`Objectif de lecture ${progress.year}: ${progressText(progress.read, progress.target)}`}
        />
      </section>
    );
  }

  const run = (action: () => Promise<{ error?: string }>, done: string, onOk?: () => void) =>
    start(async () => {
      setError("");
      setStatus("");
      try {
        const res = await action();
        if (res.error) setError(res.error);
        else {
          setStatus(done);
          onOk?.();
        }
      } catch {
        setError(OFFLINE);
      }
    });

  function save(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(value);
    if (value.trim() === "" || !Number.isInteger(n) || n < 1 || n > GOAL_MAX_TARGET) {
      setError(INVALID);
      return;
    }
    run(() => saveReadingGoal({ year, target: n }), "Objectif enregistré.", () => setEditing(false));
  }

  const form = (
    <form onSubmit={save} className="flex flex-wrap items-end gap-3" noValidate>
      <div>
        <label htmlFor={inputId} className="mb-1 block text-sm text-muted">
          Nombre de livres
        </label>
        <input
          id={inputId}
          type="number"
          inputMode="numeric"
          min={1}
          max={GOAL_MAX_TARGET}
          step={1}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="min-h-11 w-28 rounded-lg border border-border bg-background px-3 py-2 text-base outline-none focus:border-accent"
        />
      </div>
      <button
        type="submit"
        disabled={pending}
        className="min-h-11 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground disabled:opacity-60"
      >
        {progress ? "Enregistrer" : "Définir l'objectif"}
      </button>
      {progress && (
        <button
          type="button"
          onClick={() => {
            setEditing(false);
            setError("");
          }}
          className="min-h-11 rounded-lg border border-border px-4 py-2 text-sm"
        >
          Annuler
        </button>
      )}
    </form>
  );

  const yearLink = "inline-flex min-h-11 items-center rounded-lg border border-border px-3 py-1 text-sm";
  const nav = (
    <nav aria-label="Année de l'objectif" className="flex gap-2">
      {year > minYear && (
        <Link href={`/lists?year=${year - 1}`} aria-label={`Année ${year - 1}`} className={yearLink}>
          ‹ {year - 1}
        </Link>
      )}
      {(maxYear === undefined || year < maxYear) && (
        <Link href={`/lists?year=${year + 1}`} aria-label={`Année ${year + 1}`} className={yearLink}>
          {year + 1} ›
        </Link>
      )}
    </nav>
  );

  let body;
  if (!progress) {
    const readCount = counts?.counted ?? 0;
    body = (
      <>
        {readCount > 0 && <p className="mb-1 text-sm text-muted">{livres(readCount)} lu{readCount > 1 ? "s" : ""} en {year}</p>}
        <p className="mb-3">Fixez-vous un objectif pour {year}</p>
        {form}
      </>
    );
  } else {
    const p = progress;
    const pace = paceLabel(p);
    const summary = progressText(p.read, p.target);
    body = (
      <>
        <GoalBar
          percent={p.percent}
          barPercent={p.barPercent}
          label={`Objectif de lecture ${p.year}: ${summary}`}
        />
        <p className="mt-2 flex flex-wrap items-baseline gap-x-3 text-sm">
          <span className="font-medium">{p.percent} %</span>
          <span>
            {p.reached && p.period !== "past"
              ? `Objectif atteint: ${p.read} sur ${p.target} livres`
              : p.period === "past"
                ? p.read <= 1
                  ? `${p.read} livre lu sur ${p.target} en ${p.year}`
                  : `${p.read} sur ${p.target} livres lus en ${p.year}`
                : summary}
          </span>
          {p.reached && p.period === "current" && <span className="text-muted">Objectif atteint</span>}
          {pace && <span className="text-muted">{pace}</span>}
        </p>
        {p.read === 0 && p.period !== "future" && (
          <p className="mt-1 text-sm text-muted">Aucun livre terminé en {p.year} pour l&apos;instant.</p>
        )}
        {p.undated > 0 && (
          <p className="mt-1 text-xs text-muted">
            {livres(p.undated)} lu{p.undated > 1 ? "s" : ""} sans date de fin {p.undated > 1 ? "ne sont" : "n'est"} pas
            compté{p.undated > 1 ? "s" : ""} (<a href="#lus" className="inline-flex min-h-11 items-center underline">voir la liste « Lus »</a>)
          </p>
        )}
        {editing ? (
          <div className="mt-4">{form}</div>
        ) : (
          <div className="mt-4 flex gap-4 text-sm">
            <button
              type="button"
              onClick={() => {
                setValue(String(p.target));
                setEditing(true);
                setStatus("");
              }}
              className="underline"
            >
              Modifier
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (!confirm(`Supprimer l'objectif ${p.year} ? Aucun livre n'est supprimé.`)) return;
                run(() => removeReadingGoal(p.year), "Objectif supprimé.", () => {
                  setValue("");
                  setEditing(false);
                });
              }}
              className="min-h-11 text-muted hover:text-danger"
            >
              Supprimer l&apos;objectif
            </button>
          </div>
        )}
      </>
    );
  }

  return (
    <section aria-label={`Objectif de lecture ${year}`} className="rounded-xl border border-border bg-surface p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-serif text-xl font-semibold">{progress ? `Objectif ${year}` : `Objectif de lecture ${year}`}</h2>
        {nav}
      </div>
      {body}
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
      <p aria-live="polite" className="mt-2 text-sm text-muted empty:hidden">
        {status}
      </p>
    </section>
  );
}
