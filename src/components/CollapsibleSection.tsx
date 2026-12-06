"use client";

import { useEffect, useId, useState, type ReactNode } from "react";

/**
 * Section de la fiche dont on peut masquer le contenu (utile pour ne rien voir qui gâche la lecture).
 * Un lien vers l'ancre de la section (#notes, #recap…) la rouvre.
 */
export function CollapsibleSection({
  id,
  title,
  children,
  defaultOpen = true,
  revealPrefix,
  className = "mt-10 max-w-prose scroll-mt-[calc(var(--safe-t)+4rem)]",
}: {
  id?: string;
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
  /** Une ancre qui commence par ce préfixe (ex. « chapitre- ») rouvre aussi la section. */
  revealPrefix?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();

  useEffect(() => {
    if (!id) return;
    const reveal = () => {
      const hash = window.location.hash;
      if (hash === `#${id}` || (revealPrefix && hash.startsWith(`#${revealPrefix}`))) setOpen(true);
    };
    try {
      const saved = sessionStorage.getItem(`br:section:${location.pathname}:${id}`);
      if (saved !== null) setOpen(saved === "open");
    } catch { /* Stockage facultatif. */ }
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, [id, revealPrefix]);

  return (
    <section id={id} className={className}>
      <h2 className="font-serif text-xl font-semibold">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => {
            setOpen(!open);
            if (id) {
              try { sessionStorage.setItem(`br:section:${location.pathname}:${id}`, open ? "closed" : "open"); }
              catch { /* Stockage facultatif. */ }
            }
          }}
          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <span>{title}</span>
          <span aria-hidden className="text-sm font-normal text-muted">
            {open ? "▴" : "▾"}
          </span>
        </button>
      </h2>
      <div id={bodyId} hidden={!open} className="mt-1">
        {children}
      </div>
    </section>
  );
}
