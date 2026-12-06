"use client";

import { useEffect, useState } from "react";
import { applyBulk, MAX_CHAPTERS, MAX_TITLE_LENGTH } from "@/lib/chaptersCore";

const secondary = "min-h-11 rounded-lg border border-border bg-surface px-3 text-sm hover:border-accent disabled:opacity-50";

/**
 * Éditeur des chapitres de l'exemplaire: un champ par chapitre (titre, vide = «Chapitre k»), ajout et retrait,
 * ajout en masse (un nombre, ou une liste de titres un par ligne). Réduire N ne supprime rien: les notes et chapitres
 * lus au-delà sont conservés (masqués), après confirmation.
 */
export function ChapterSetup({
  total,
  titles,
  read,
  noteCounts,
  onSave,
  onCancel,
}: {
  total: number | null;
  /** Titres actuels (longueur `total`, chaînes vides = défaut). */
  titles: string[];
  read: number[];
  noteCounts: Record<number, number>;
  /** Retourne un message d'erreur, sinon null. `total` null = retirer les chapitres. */
  onSave: (total: number | null, titles: string[]) => Promise<string | null>;
  onCancel?: () => void;
}) {
  const fromServer = () => Array.from({ length: total ?? 0 }, (_, i) => titles[i] ?? "");
  const [draft, setDraft] = useState<string[]>(fromServer);
  const [bulk, setBulk] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Reprend la valeur du serveur (autre onglet, rafraîchissement, enregistrement).
  const serverKey = JSON.stringify([total, titles]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setDraft(fromServer()), [serverKey]);

  const next = draft.length;

  async function save(count: number | null) {
    setError(null);
    const hidden =
      count !== null &&
      (read.some((c) => c > count) || Object.keys(noteCounts).some((c) => Number(c) > count && noteCounts[Number(c)] > 0));
    if (hidden && !confirm(`Des notes ou des chapitres lus dépassent ${count}. Ils sont conservés mais masqués.`)) return;
    setBusy(true);
    const message = await onSave(count, count === null ? [] : draft);
    setBusy(false);
    if (message) setError(message);
    else onCancel?.();
  }

  return (
    <div className="space-y-3">
      {next > 0 ? (
        <ol className="space-y-2">
          {draft.map((t, i) => (
            <li key={i} className="flex items-center gap-2">
              <span aria-hidden="true" className="w-8 shrink-0 text-right text-sm tabular-nums text-muted">
                {i + 1}
              </span>
              <input
                type="text"
                value={t}
                maxLength={MAX_TITLE_LENGTH}
                placeholder={`Chapitre ${i + 1}`}
                aria-label={`Titre du chapitre ${i + 1}`}
                onChange={(e) => setDraft((d) => d.map((x, j) => (j === i ? e.target.value : x)))}
                className="h-11 min-w-0 flex-1 rounded-md border border-border bg-surface px-3 text-base text-foreground placeholder:text-muted"
              />
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted">Aucun chapitre. Ajoutez-en un, ou plusieurs d&apos;un coup.</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={next >= MAX_CHAPTERS}
          onClick={() => setDraft((d) => [...d, ""])}
          className={secondary}
        >
          Ajouter un chapitre
        </button>
        <button type="button" disabled={next === 0} onClick={() => setDraft((d) => d.slice(0, -1))} className={secondary}>
          Retirer le dernier
        </button>
        <span className="text-sm text-muted">
          {next} / {MAX_CHAPTERS}
        </span>
      </div>

      <details className="text-sm">
        <summary className="min-h-11 cursor-pointer py-2 text-muted hover:text-foreground">Ajouter plusieurs chapitres</summary>
        <div className="space-y-2 pt-1">
          <label className="block text-muted" htmlFor="chapter-bulk">
            Un nombre (chapitres sans titre ajoutés), ou une liste de titres, un par ligne (elle remplace les titres à partir du
            chapitre 1).
          </label>
          <textarea
            id="chapter-bulk"
            value={bulk}
            onChange={(e) => setBulk(e.target.value)}
            rows={4}
            placeholder={"12\nou\nPrologue\nChapitre 1\nChapitre 2"}
            className="w-full rounded-md border border-border bg-surface p-3 text-base text-foreground placeholder:text-muted"
          />
          <button
            type="button"
            disabled={bulk.trim() === ""}
            onClick={() => {
              setDraft((d) => applyBulk(d, bulk));
              setBulk("");
            }}
            className={secondary}
          >
            Ajouter
          </button>
        </div>
      </details>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => save(next === 0 ? null : next)}
          className="min-h-11 rounded-lg bg-accent px-4 text-sm font-medium text-accent-foreground disabled:opacity-50"
        >
          {next === 0 && total !== null ? "Retirer les chapitres" : "Enregistrer"}
        </button>
        {onCancel && (
          <button type="button" disabled={busy} onClick={onCancel} className={secondary}>
            Annuler
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
