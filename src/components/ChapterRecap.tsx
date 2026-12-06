"use client";

import { SpoilerText } from "./SpoilerText";
import { useState } from "react";
import { recapToText, type Recap } from "@/lib/chapterRecap";

/** Copie dans le presse-papiers; repli `textarea` + `execCommand` si l'API n'est pas disponible. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      area.remove();
    }
  }
}

/** Récap de fin de livre: les notes de chapitre, chapitre par chapitre, avec copie en texte brut. */
export function ChapterRecap({ recap, title, total }: { recap: Recap; title: string; total: number | null }) {
  const [copied, setCopied] = useState<"ok" | "error" | null>(null);

  return (
    <div className="space-y-4">
      {recap.sections.map((s) => (
        <div key={s.chapter}>
          <h3 className="font-medium">
            {s.label}
            {s.beyondTotal && total !== null && <span className="font-normal text-muted"> (au-delà du chapitre {total})</span>}
          </h3>
          <ul className="mt-1 space-y-1 text-sm">
            {s.notes.map((n, i) => (
              <li key={i} className="whitespace-pre-line">
                {n.isQuote ? <em>« <SpoilerText text={n.content}/> »</em> : <SpoilerText text={n.content}/>}
                {n.page !== null && <span className="text-muted"> (p. {n.page})</span>}
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <button
          type="button"
          onClick={async () => setCopied((await copyText(recapToText(recap, title, total))) ? "ok" : "error")}
          className="min-h-11 rounded-lg border border-border px-4 hover:border-accent"
        >
          Copier le récap
        </button>
        <a href="#review" className="text-accent hover:underline">
          Rédiger / voir mon avis
        </a>
        <span role="status" className="text-muted empty:hidden">
          {copied === "ok" ? "Copié" : copied === "error" ? "Copie impossible" : ""}
        </span>
      </div>
    </div>
  );
}
