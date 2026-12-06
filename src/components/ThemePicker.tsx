"use client";

import { useState, useTransition } from "react";
import { setAccent, setTheme } from "@/app/themeActions";
// Types seulement: ne pas importer de valeurs de "@/lib/theme" ici (il dépend de next/headers, serveur uniquement).
import type { Accent, Theme } from "@/lib/theme";

const THEME_OPTIONS: { value: Theme; label: string }[] = [
  { value: "auto", label: "Automatique" },
  { value: "light", label: "Clair" },
  { value: "dark", label: "Sombre" },
  { value: "color", label: "Coloré" },
];

const ACCENT_OPTIONS: { value: Accent; label: string }[] = [
  { value: "violet", label: "Violet" },
  { value: "bleu", label: "Bleu" },
  { value: "vert", label: "Vert" },
  { value: "rose", label: "Rose" },
  { value: "orange", label: "Orange" },
];

function Mock({ theme, accent, className = "" }: { theme: "light" | "dark" | "color"; accent: Accent; className?: string }) {
  return (
    <div
      data-theme={theme}
      data-accent={accent}
      className={`flex items-center justify-center gap-1 bg-background text-foreground ${className}`}
    >
      <span className="font-serif text-sm font-semibold">Aa</span>
      <span className="h-2.5 w-2.5 rounded-full bg-accent" />
    </div>
  );
}

function Preview({ value, accent }: { value: Theme; accent: Accent }) {
  if (value === "auto") {
    return (
      <div aria-hidden="true" className="flex h-10 w-16 overflow-hidden rounded-md border border-border">
        <Mock theme="light" accent={accent} className="w-1/2" />
        <Mock theme="dark" accent={accent} className="w-1/2" />
      </div>
    );
  }
  return (
    <div aria-hidden="true" className="h-10 w-16 overflow-hidden rounded-md border border-border">
      <Mock theme={value} accent={accent} className="h-full w-full" />
    </div>
  );
}

export function ThemePicker({ theme, accent }: { theme: Theme; accent: Accent }) {
  const [currentTheme, setCurrentTheme] = useState<Theme>(theme);
  const [currentAccent, setCurrentAccent] = useState<Accent>(accent);
  const [error, setError] = useState("");
  const [, startTransition] = useTransition();

  const root = () => document.documentElement;

  function chooseTheme(v: Theme) {
    const previous = currentTheme;
    setError("");
    setCurrentTheme(v);
    root().dataset.theme = v;
    startTransition(async () => {
      try {
        await setTheme(v);
      } catch {
        setCurrentTheme(previous);
        root().dataset.theme = previous;
        setError("Impossible d'enregistrer le thème. Réessayez.");
      }
    });
  }

  function chooseAccent(v: Accent) {
    const previous = currentAccent;
    setError("");
    setCurrentAccent(v);
    root().dataset.accent = v;
    startTransition(async () => {
      try {
        await setAccent(v);
      } catch {
        setCurrentAccent(previous);
        root().dataset.accent = previous;
        setError("Impossible d'enregistrer l'accent. Réessayez.");
      }
    });
  }

  return (
    <div>
      <p className="mb-3 text-sm text-muted">Automatique suit le réglage de votre appareil.</p>

      <p id="theme-label" className="mb-2 text-sm font-medium">Thème</p>
      <div role="radiogroup" aria-labelledby="theme-label" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {THEME_OPTIONS.map((o) => (
          <label key={o.value} className="block cursor-pointer">
            <input
              type="radio"
              name="theme"
              value={o.value}
              checked={currentTheme === o.value}
              onChange={() => chooseTheme(o.value)}
              className="peer sr-only"
            />
            <span className="flex min-h-11 flex-col items-center gap-2 rounded-xl border border-border bg-surface p-3 ring-offset-background peer-checked:border-accent peer-checked:ring-2 peer-checked:ring-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-focus-visible:ring-offset-2">
              <Preview value={o.value} accent={currentAccent} />
              <span className="text-sm">
                {o.label}
                {currentTheme === o.value && <span className="sr-only"> (sélectionné)</span>}
              </span>
              <span aria-hidden="true" className={`text-xs ${currentTheme === o.value ? "text-accent" : "invisible"}`}>
                ✓ Sélectionné
              </span>
            </span>
          </label>
        ))}
      </div>

      {currentTheme === "color" && (
        <div className="mt-5">
          <p id="accent-label" className="mb-1 text-sm font-medium">Couleur d&apos;accent</p>
          <div role="radiogroup" aria-labelledby="accent-label" className="flex flex-wrap">
            {ACCENT_OPTIONS.map((o) => (
              <label key={o.value} className="flex h-12 w-12 cursor-pointer items-center justify-center" title={o.label}>
                <input
                  type="radio"
                  name="accent"
                  value={o.value}
                  aria-label={o.label}
                  checked={currentAccent === o.value}
                  onChange={() => chooseAccent(o.value)}
                  className="peer sr-only"
                />
                <span
                  data-theme="color"
                  data-accent={o.value}
                  aria-hidden="true"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-sm text-accent-foreground ring-offset-background peer-checked:ring-2 peer-checked:ring-foreground peer-checked:ring-offset-2 peer-focus-visible:ring-2 peer-focus-visible:ring-foreground peer-focus-visible:ring-offset-2"
                >
                  {currentAccent === o.value ? "✓" : ""}
                </span>
              </label>
            ))}
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
