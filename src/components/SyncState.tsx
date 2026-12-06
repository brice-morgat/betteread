"use client";

import { useState, useTransition } from "react";
import { dismissSyncConflict, dismissSyncOp, retrySyncOp } from "@/app/actions";
import type { ConflictKey } from "@/lib/goodreadsMerge";
import type { ConflictView, SyncStateData } from "@/lib/syncState";

const SHELF_LABEL: Record<string, string> = { "to-read": "À lire", "currently-reading": "En cours", read: "Lu" };
const STATUS_LABEL: Record<string, string> = { "to-read": "À lire", reading: "En cours", read: "Lu" };
const FIELD_LABEL: Record<ConflictKey, string> = {
  status: "Statut",
  rating: "Note",
  dateStarted: "Date de début",
  dateRead: "Date de fin",
  lists: "Listes",
  review: "Avis",
};

function show(field: ConflictKey, value: ConflictView["local"]): string {
  if (value === null) return field === "status" ? "non classé" : field === "lists" ? "retiré" : "vide";
  if (field === "lists") return String(value);
  if (field === "review") return value ? `«${String(value).slice(0, 60)}${String(value).length > 60 ? "…" : ""}»` : "vide";
  if (field === "status") return STATUS_LABEL[value] ?? String(value);
  if (field === "rating") return `${value.toLocaleString("fr-FR")}/5`;
  return new Date(value).toLocaleDateString("fr-FR", { timeZone: "UTC" });
}

const button = "rounded-lg border border-border px-3 py-1 hover:border-accent disabled:opacity-50";

/** Ce qui attend d'être envoyé à Goodreads, ce qui a été refusé et ce qui diffère des deux côtés. */
export function SyncState({
  ops,
  conflicts,
  writeEnabled,
  direct,
}: SyncStateData & { writeEnabled: boolean; direct: boolean }) {
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (action: () => Promise<{ error?: string }>) =>
    startTransition(async () => {
      setError(null);
      try {
        setError((await action()).error ?? null);
      } catch {
        setError("Action impossible. Vérifiez votre connexion.");
      }
    });

  const list = (title: string, items: SyncStateData["ops"]) =>
    items.length > 0 && (
      <div>
        <p className="font-medium">
          {title} ({items.length})
        </p>
        <ul className="mt-2 divide-y divide-border">
          {items.map((op) => (
            <li key={op.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="min-w-0 flex-1">
                {op.title}
                <span className="text-muted">
                  {" "}
                  →{" "}
                  {op.review
                    ? "avis"
                    : op.percent
                    ? `progression ${op.percent} %`
                    : op.rating
                      ? `note ${op.rating.toLocaleString("fr-FR")}/5`
                      : (SHELF_LABEL[op.shelfName] ?? op.shelfName)}
                </span>
                {op.error && <span className="block text-danger">{op.error}</span>}
              </span>
              {op.status === "failed" && writeEnabled && (
                <button disabled={busy} onClick={() => run(() => retrySyncOp(op.id))} className={button}>
                  Réessayer
                </button>
              )}
              <button disabled={busy} onClick={() => run(() => dismissSyncOp(op.id))} className={button}>
                {op.status === "failed" ? "Ignorer" : "Annuler l'envoi"}
              </button>
            </li>
          ))}
        </ul>
      </div>
    );

  return (
    <div className="space-y-4 rounded-xl border border-border bg-surface p-4 text-sm">
      {!ops.length && !conflicts.length && <p className="text-muted">Rien en attente, aucun échec ni conflit.</p>}
      {ops.some((o) => o.status === "pending") && (!direct || !writeEnabled) && (
        <p role="status" className="text-danger">
          {!direct
            ? "Rien ne partira tout seul: BetterRead n'a pas reçu votre session Goodreads (voir «Connexion directe» ci-dessus)."
            : "Cochez «Envoyer mes changements vers Goodreads» pour que ces envois partent."}
        </p>
      )}
      {list(
        "En attente d'envoi",
        ops.filter((o) => o.status === "pending"),
      )}
      {list(
        "Échecs",
        ops.filter((o) => o.status === "failed"),
      )}
      {conflicts.length > 0 && (
        <div>
          <p className="font-medium">Conflits ({conflicts.length})</p>
          <p className="text-muted">
            Différent ici et sur Goodreads: la valeur d&apos;ici a été conservée. Un retrait fait sur Goodreads (note ou
            date effacée, liste quittée) est seulement signalé: corrigez-le ici si vous le voulez.
          </p>
          <ul className="mt-2 divide-y divide-border">
            {conflicts.map((c) => (
              <li key={`${c.id}:${c.field}`} className="flex flex-wrap items-center gap-2 py-2">
                <span className="min-w-0 flex-1">
                  {c.title}
                  <span className="block text-muted">
                    {FIELD_LABEL[c.field]}: ici {show(c.field, c.local)} · Goodreads {show(c.field, c.goodreads)}
                  </span>
                </span>
                <button disabled={busy} onClick={() => run(() => dismissSyncConflict(c.id, c.field))} className={button}>
                  Ignorer
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
