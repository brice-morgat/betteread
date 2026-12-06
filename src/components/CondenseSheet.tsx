"use client";

import { useMemo, useState } from "react";
import { buildCondense, composeFromTemplate, defaultChapter, frNumber, suggestRating, type CondenseInput } from "@/lib/condense";
import { Sheet } from "./Sheet";
import { SpoilerText } from "./SpoilerText";
import { field, primary, secondary } from "./social/client";

/** « Préparer mon avis »: assemblage de mes notes ou gabarit guidé, sans IA. Rien n'est enregistré ici. */
export function CondenseSheet({
  open,
  onClose,
  input,
  onInsert,
  onRating,
}: {
  open: boolean;
  onClose: () => void;
  input: CondenseInput;
  onInsert: (text: string) => void;
  onRating: (rating: number) => void;
}) {
  const condense = useMemo(() => buildCondense(input), [input]);
  const suggested = suggestRating(condense.perChapter.map((c) => c.rating));
  const [tab, setTab] = useState<"notes" | "guided">("notes");
  const startChapter = defaultChapter(input);
  const [liked, setLiked] = useState("");
  const [disliked, setDisliked] = useState("");
  const [chapter, setChapter] = useState<number | null>(startChapter);
  const [chapterWhy, setChapterWhy] = useState("");
  const [quoteIndex, setQuoteIndex] = useState(-1);
  const [recommend, setRecommend] = useState("");

  const picked = condense.perChapter.find((c) => c.chapter === chapter) ?? null;
  const guided = composeFromTemplate({
    liked,
    disliked,
    chapter: picked?.title ?? "",
    chapterWhy,
    quote: condense.quotes[quoteIndex] ?? null,
    recommend,
  });
  const text = tab === "notes" ? condense.text : guided;

  const tabClass = (active: boolean) =>
    `min-h-11 flex-1 rounded-lg px-3 text-sm font-medium ${active ? "bg-accent text-accent-foreground" : "text-muted"}`;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Préparer mon avis"
      fullHeight
      footer={
        <div className="flex items-center gap-3">
          <button type="button" disabled={!text} onClick={() => onInsert(text)} className={`${primary} flex-1`}>
            Insérer dans mon avis
          </button>
          <span className="text-xs text-muted">{text.length} car.</span>
        </div>
      }
    >
      <div role="tablist" aria-label="Façon de préparer l'avis" className="flex gap-1 rounded-xl border border-border p-1">
        <button type="button" role="tab" aria-selected={tab === "notes"} onClick={() => setTab("notes")} className={tabClass(tab === "notes")}>
          Assembler mes notes
        </button>
        <button type="button" role="tab" aria-selected={tab === "guided"} onClick={() => setTab("guided")} className={tabClass(tab === "guided")}>
          Guidé
        </button>
      </div>

      {suggested !== null && (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span>Vos notes de chapitres donnent environ {frNumber(suggested)}/5.</span>
          <button type="button" onClick={() => onRating(suggested)} className={secondary}>
            Utiliser cette note
          </button>
        </p>
      )}

      {tab === "notes" ? (
        <div role="tabpanel" className="mt-3">
          {condense.text ? (
            <div className="whitespace-pre-wrap rounded-lg border border-border p-3 text-sm leading-relaxed">
              <SpoilerText text={condense.text} />
            </div>
          ) : (
            <p className="text-sm text-muted">Rien à assembler: ajoutez des notes pendant la lecture.</p>
          )}
        </div>
      ) : (
        <div role="tabpanel" className="mt-3 space-y-3">
          <label className="block text-sm">
            Ce que j&apos;ai aimé
            <textarea value={liked} onChange={(e) => setLiked(e.target.value)} rows={3} className={field} />
          </label>
          <label className="block text-sm">
            Ce que je n&apos;ai pas aimé
            <textarea value={disliked} onChange={(e) => setDisliked(e.target.value)} rows={3} className={field} />
          </label>
          <label className="block text-sm">
            Chapitre marquant
            <select
              value={chapter ?? ""}
              onChange={(e) => setChapter(e.target.value ? Number(e.target.value) : null)}
              className={field}
            >
              <option value="">Aucun</option>
              {condense.perChapter.map((c) => (
                <option key={c.chapter} value={c.chapter}>
                  {c.title}
                  {c.rating !== null ? ` (${frNumber(c.rating)}/5)` : ""}
                </option>
              ))}
            </select>
          </label>
          {picked && (picked.review || picked.notes.length > 0) && (
            <div className="rounded-lg border border-border p-3 text-sm text-muted">
              {picked.review && <SpoilerText text={picked.review} />}
              {picked.notes.map((n, i) => (
                <p key={i} className="mt-1">
                  <SpoilerText text={n.isQuote ? `« ${n.content} »` : n.content} />
                </p>
              ))}
            </div>
          )}
          {picked && (
            <label className="block text-sm">
              Pourquoi ce chapitre
              <textarea value={chapterWhy} onChange={(e) => setChapterWhy(e.target.value)} rows={2} className={field} />
            </label>
          )}
          {condense.quotes.length > 0 && (
            <label className="block text-sm">
              Citation à garder
              <select value={quoteIndex} onChange={(e) => setQuoteIndex(Number(e.target.value))} className={field}>
                <option value={-1}>Aucune</option>
                {condense.quotes.map((q, i) => (
                  <option key={i} value={i}>
                    {q.content.length > 70 ? `${q.content.slice(0, 70)}…` : q.content}
                    {q.page !== null ? ` (p. ${q.page})` : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block text-sm">
            Je le recommande à…
            <input value={recommend} onChange={(e) => setRecommend(e.target.value)} className={field} />
          </label>
          {guided && (
            <div aria-label="Aperçu" className="whitespace-pre-wrap rounded-lg border border-border p-3 text-sm">
              <SpoilerText text={guided} />
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
