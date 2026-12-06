"use client";

import { useId, useState } from "react";

const VISIBLE = 6;

/** Genres du livre en pastilles (texte simple); au-delà de 6, «+ N autres» déplie le reste. */
export function GenreTags({ genres }: { genres?: string[] }) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  if (!genres?.length) return null;

  const hidden = genres.length - VISIBLE;
  const shown = expanded || hidden <= 0 ? genres : genres.slice(0, VISIBLE);

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <ul id={listId} aria-label="Genres" className="flex flex-wrap items-center gap-2">
        {shown.map((g) => (
          <li key={g} className="rounded-full border border-border bg-surface px-3 py-1 text-xs text-muted">
            {g}
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setExpanded((v) => !v)}
          className="min-h-11 rounded-full px-2 text-xs font-medium text-accent underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {expanded ? "Voir moins" : `+ ${hidden} ${hidden > 1 ? "autres" : "autre"}`}
        </button>
      )}
    </div>
  );
}
