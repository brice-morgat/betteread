"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ImportSummary } from "@/lib/importGoodreads";

interface Preview {
  total: number;
  read: number;
  reading: number;
  toRead: number;
  withReview: number;
  customShelves: number;
}

/** Import de l'export CSV Goodreads (avec aperçu avant écriture) et export vers Goodreads. */
export function GoodreadsTransfer() {
  const router = useRouter();
  const [csv, setCsv] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function post(dryRun: boolean, text: string) {
    const res = await fetch("/api/import/goodreads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ csv: text, dryRun }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? "Erreur");
    return json;
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setPreview(null);
    setSummary(null);
    setError(null);
    if (!file) return;
    setFileName(file.name);
    setBusy(true);
    try {
      const text = await file.text();
      setCsv(text);
      setPreview((await post(true, text)).preview);
    } catch (err) {
      setCsv(null);
      setError(err instanceof Error ? err.message : "Erreur");
    } finally {
      setBusy(false);
    }
  }

  async function runImport() {
    if (!csv) return;
    setBusy(true);
    setError(null);
    try {
      setSummary((await post(false, csv)).summary);
      setPreview(null);
      setCsv(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <section>
        <h3 className="mb-1 font-medium">Importer depuis Goodreads</h3>
        <ol className="mb-3 list-decimal space-y-1 pl-5 text-sm text-muted">
          <li>Sur Goodreads: Mon profil → Mes livres → « Import and export » → « Export Library ».</li>
          <li>Téléchargez le fichier <code>goodreads_library_export.csv</code> (il peut mettre quelques minutes à être prêt).</li>
          <li>Choisissez-le ci-dessous: un aperçu s&apos;affiche avant toute écriture.</li>
        </ol>
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={onFile}
          aria-label="Fichier d'export Goodreads"
          className="block min-h-11 max-w-full text-base file:mr-3 file:min-h-11 file:rounded-lg file:border file:border-border file:bg-surface file:px-3 file:py-2"
        />

        {preview && (
          <div className="mt-4 rounded-xl border border-border bg-surface p-4 text-sm">
            <p className="font-medium">
              {fileName}: {preview.total} livre{preview.total > 1 ? "s" : ""}
            </p>
            <ul className="mt-2 space-y-0.5 text-muted">
              <li>{preview.read} lu{preview.read > 1 ? "s" : ""}</li>
              <li>{preview.reading} en cours</li>
              <li>{preview.toRead} à lire</li>
              <li>{preview.withReview} avec note ou avis</li>
              <li>{preview.customShelves} étagère{preview.customShelves > 1 ? "s" : ""} personnalisée{preview.customShelves > 1 ? "s" : ""} (importées comme listes)</li>
            </ul>
            <p className="mt-2 text-muted">
              L&apos;import n&apos;écrase rien: un livre déjà classé ici garde son statut, et un avis déjà écrit est conservé.
            </p>
            <button
              onClick={runImport}
              disabled={busy}
              className="mt-3 rounded-lg bg-accent px-4 py-2 font-medium text-accent-foreground disabled:opacity-60"
            >
              {busy ? "Import en cours…" : `Importer ${preview.total} livres`}
            </button>
          </div>
        )}

        {summary && (
          <div role="status" className="mt-4 rounded-xl border border-border bg-surface p-4 text-sm">
            <p className="font-medium">Import terminé</p>
            <ul className="mt-2 space-y-0.5 text-muted">
              <li>{summary.booksCreated} livre(s) ajouté(s), {summary.booksMatched} déjà connu(s)</li>
              <li>{summary.statusSet} statut(s) appliqué(s), {summary.statusKept} conservé(s) tel(s) quel(s)</li>
              <li>{summary.reviewsAdded} avis ajouté(s), {summary.reviewsKept} conservé(s)</li>
              <li>{summary.listsAdded} ajout(s) dans des listes, {summary.notesAdded} note(s) privée(s) reprise(s)</li>
            </ul>
            {summary.errors.length > 0 && (
              <details className="mt-2">
                <summary className="cursor-pointer text-danger">{summary.errors.length} livre(s) en erreur</summary>
                <ul className="mt-1 list-disc pl-5">
                  {summary.errors.map((e, i) => (
                    <li key={i}>{e.title}: {e.message}</li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        {error && (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        )}
      </section>

      <section>
        <h3 className="mb-1 font-medium">Exporter vers Goodreads</h3>
        <p className="mb-3 text-sm text-muted">
          Génère un fichier CSV (statuts, notes, avis, listes) à importer sur{" "}
          <span className="whitespace-nowrap">goodreads.com/review/import</span>. Goodreads rapproche les livres par ISBN:
          ceux sans ISBN peuvent ne pas être reconnus.
        </p>
        <a
          href="/api/export/goodreads"
          download
          className="inline-flex min-h-11 items-center rounded-lg border border-border bg-surface px-4 py-2 text-sm hover:border-accent"
        >
          Télécharger le CSV pour Goodreads
        </a>
      </section>
    </div>
  );
}
