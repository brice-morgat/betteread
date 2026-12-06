import { chapterTitle } from "./chaptersCore";

/** Récap de fin de livre: les notes regroupées par chapitre. Fonctions pures. */
export interface RecapNote {
  content: string;
  page: number | null;
  isQuote: boolean;
  chapter: number | null;
  createdAt: string;
}

export interface RecapSection {
  chapter: number;
  /** Titre du chapitre (personnalisé, sinon «Chapitre n»). */
  label: string;
  beyondTotal: boolean;
  notes: RecapNote[];
}

export interface Recap {
  sections: RecapSection[];
  isEmpty: boolean;
}

/** Les notes sans chapitre sont ignorées; sections par chapitre croissant, notes par date croissante. */
export function buildRecap(notes: RecapNote[], total: number | null, titles: readonly string[] = []): Recap {
  const byChapter = new Map<number, RecapNote[]>();
  for (const n of notes) {
    if (n.chapter === null) continue;
    byChapter.set(n.chapter, [...(byChapter.get(n.chapter) ?? []), n]);
  }
  const sections = [...byChapter.entries()]
    .sort(([a], [b]) => a - b)
    .map(([chapter, list]) => ({
      chapter,
      label: chapterTitle(titles, chapter),
      beyondTotal: total !== null && chapter > total,
      notes: [...list].sort((x, y) => x.createdAt.localeCompare(y.createdAt)),
    }));
  return { sections, isEmpty: sections.length === 0 };
}

/** Texte brut à copier: sauts de ligne `\n`, aucune date. */
export function recapToText(recap: Recap, title: string, total: number | null = null): string {
  const lines = [`Récap de mes chapitres: ${title}`];
  for (const s of recap.sections) {
    lines.push("", s.beyondTotal && total !== null ? `${s.label} (au-delà de ${total})` : s.label);
    for (const n of s.notes) {
      const text = n.isQuote ? `« ${n.content} »` : n.content;
      lines.push(`- ${text}${n.page !== null ? ` (p. ${n.page})` : ""}`);
    }
  }
  return lines.join("\n");
}
