"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { TROPE_GROUPS } from "../data/tropes";
import { searchTropes, tropeHref, tropeLabel, type TropeLang, type TropeMatch } from "@/lib/tropes";

/**
 * Section « Thèmes et tropes » d'une fiche: tropes détectés (texte, sujets, livres connus) et étiquettes
 * personnelles de l'utilisateur (soulignées, avec croix de retrait), plus le sélecteur du catalogue.
 */
export function TropeTags({
  bookRef,
  detected,
  initialPersonal,
  lang,
}: {
  bookRef: string;
  detected: TropeMatch[];
  initialPersonal: string[];
  lang: TropeLang;
}) {
  const [personal, setPersonal] = useState(initialPersonal);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const headingId = useId();

  const personalSet = new Set(personal);
  const others = detected.filter((d) => !personalSet.has(d.slug));
  const hasAny = personal.length > 0 || others.length > 0;

  async function change(action: "add" | "remove", slug: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/tags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ref: bookRef, slug }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Erreur");
      setPersonal(json.tags as string[]);
      setStatus(`${action === "add" ? "Ajouté" : "Retiré"} : ${tropeLabel(slug, lang)}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3">
      {hasAny && (
        <>
          <h2 id={headingId} className="text-xs font-medium uppercase tracking-wide text-muted">
            Thèmes et tropes
          </h2>
          <ul aria-labelledby={headingId} className="mt-1 flex flex-wrap items-center gap-2">
            {personal.map((slug) => (
              <li
                key={`p-${slug}`}
                className="flex min-h-11 items-center rounded-full border border-accent bg-surface pl-3 text-xs text-foreground"
              >
                <Link
                  href={tropeHref(slug, lang)}
                  className="underline decoration-accent decoration-2 underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {tropeLabel(slug, lang)}
                  <span className="sr-only"> (ajouté par vous)</span>
                </Link>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => change("remove", slug)}
                  aria-label={`Retirer le trope ${tropeLabel(slug, lang)}`}
                  className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-base text-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50"
                >
                  <span aria-hidden="true">×</span>
                </button>
              </li>
            ))}
            {others.map((d) => (
              <li key={`d-${d.slug}`} className="flex min-h-11 items-center rounded-full border border-border bg-surface text-xs text-muted">
                <Link
                  href={tropeHref(d.slug, lang)}
                  className="flex min-h-11 items-center rounded-full px-3 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {tropeLabel(d.slug, lang)}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-1 min-h-11 rounded-full px-2 text-xs font-medium text-accent underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        + Ajouter un trope
      </button>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <p role="status" aria-live="polite" className="sr-only">
        {status}
      </p>
      {open && (
        <TropePicker
          lang={lang}
          selected={personalSet}
          busy={busy}
          error={error}
          onToggle={(slug, on) => change(on ? "add" : "remove", slug)}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

function TropePicker({
  lang,
  selected,
  busy,
  error,
  onToggle,
  onClose,
}: {
  lang: TropeLang;
  selected: Set<string>;
  busy: boolean;
  error: string | null;
  onToggle: (slug: string, on: boolean) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const results = useMemo(() => searchTropes(query, lang), [query, lang]);
  const groupLabel = (g: string) => TROPE_GROUPS.find((x) => x.id === g)?.label ?? g;

  useEffect(() => {
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-20 flex items-end justify-center bg-black/50 md:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Ajouter un trope"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88dvh] w-full max-w-md flex-col rounded-t-2xl bg-surface p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] md:rounded-2xl"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-serif text-xl font-semibold">Ajouter un trope</h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-lg px-3 text-sm font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Fermer
          </button>
        </div>
        <label htmlFor="trope-search" className="sr-only">
          Rechercher un trope
        </label>
        <input
          id="trope-search"
          ref={input}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Rechercher (ex. slow burn, huis clos)"
          autoComplete="off"
          className="mt-3 min-h-11 w-full rounded-lg border border-border bg-background px-3 text-base"
        />
        {error && (
          <p role="alert" className="mt-2 text-sm text-danger">
            {error}
          </p>
        )}
        <ul className="mt-3 min-h-0 flex-1 overflow-y-auto">
          {results.map((t) => {
            const on = selected.has(t.slug);
            return (
              <li key={t.slug}>
                <button
                  type="button"
                  aria-pressed={on}
                  disabled={busy}
                  onClick={() => onToggle(t.slug, !on)}
                  className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-2 text-left text-sm hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-60"
                >
                  <span>
                    {lang === "fr" ? t.fr : t.en}
                    <span className="ml-2 text-xs text-muted">{groupLabel(t.group)}</span>
                  </span>
                  <span aria-hidden="true" className={on ? "font-semibold text-accent" : "text-muted"}>
                    {on ? "✓" : "+"}
                  </span>
                  <span className="sr-only">{on ? "ajouté, appuyer pour retirer" : "appuyer pour ajouter"}</span>
                </button>
              </li>
            );
          })}
          {results.length === 0 && <li className="px-2 py-3 text-sm text-muted">Aucun trope ne correspond.</li>}
        </ul>
      </div>
    </div>
  );
}
