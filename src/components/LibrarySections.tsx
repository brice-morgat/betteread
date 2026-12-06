"use client";

import { useEffect, useState, type ReactNode } from "react";

type Section = { id: string; label: string; count: number; body: ReactNode };

/** Les ancres restent partageables et le bouton Retour retrouve le rayon précédent. */
export function LibrarySections({ sections }: { sections: Section[] }) {
  const [active, setActive] = useState(sections[0].id);
  useEffect(() => {
    const readHash = () => setActive(window.location.hash.slice(1) || sections[0].id);
    readHash();
    window.addEventListener("hashchange", readHash);
    window.addEventListener("popstate", readHash);
    return () => {
      window.removeEventListener("hashchange", readHash);
      window.removeEventListener("popstate", readHash);
    };
  }, [sections]);
  const section = sections.find((s) => s.id === active) ?? sections[0];
  return (
    <div className="min-w-0">
      <nav aria-label="Rayons de la bibliothèque" className="-mx-5 mb-5 flex snap-x gap-2 overflow-x-auto px-5 pb-2">
        {sections.map((s) => (
          <a key={s.id} href={`#${s.id}`} aria-current={section.id === s.id ? "page" : undefined}
            onClick={() => setActive(s.id)}
            className={`inline-flex min-h-11 shrink-0 snap-start items-center gap-2 rounded-full border px-4 text-sm font-medium ${section.id === s.id ? "border-accent bg-accent text-accent-foreground" : "border-border bg-surface"}`}>
            {s.label}<span className="tabular-nums">{s.count}</span>
          </a>
        ))}
      </nav>
      <section id={section.id} aria-label={section.label} className="scroll-mt-24">{section.body}</section>
    </div>
  );
}
