"use client";

import { useState } from "react";
import type { LibraryState, Status } from "@/lib/library";
import { ProgressControl } from "./ProgressControl";
import { useLibrary, type ListInfo } from "./useLibrary";

const OPTIONS: { value: Status; label: string }[] = [
  { value: "to-read", label: "À lire" },
  { value: "reading", label: "En cours" },
  { value: "read", label: "Lu" },
];

/** Statut, progression et listes personnalisées d'un livre. `bookRef` = isbn_/ol_/gb_ ou id interne. */
export function BookActions({
  bookRef,
  initial,
  initialLists,
}: {
  bookRef: string;
  initial: LibraryState;
  initialLists: ListInfo[];
}) {
  const { state, lists, error, busy, call } = useLibrary(initial, initialLists);
  const [showLists, setShowLists] = useState(false);
  const [newName, setNewName] = useState("");

  const setStatus = (status: Status | null) => call({ action: "status", ref: bookRef, status });

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Statut de lecture" className="inline-flex overflow-hidden rounded-lg border border-border">
        {OPTIONS.map((o) => {
          const active = state.status === o.value;
          return (
            <button
              key={o.value}
              disabled={busy}
              aria-pressed={active}
              onClick={() => setStatus(active ? null : o.value)}
              className={`min-h-11 px-4 py-2 text-sm ${
                active ? "bg-accent text-accent-foreground" : "bg-surface hover:bg-border/50"
              }`}
            >
              {o.value === "reading" && !active ? "Commencer" : o.label}
            </button>
          );
        })}
      </div>

      {state.status === "reading" && (
        <ProgressControl
          state={state}
          onSave={(v) => call({ action: "progress", ref: bookRef, ...v })}
          onFinish={() => setStatus("read")}
        />
      )}

      <div>
        <button
          onClick={() => setShowLists((s) => !s)}
          aria-expanded={showLists}
          className="min-h-11 rounded-lg border border-border px-4 py-2 text-sm hover:border-accent"
        >
          + Ajouter à une liste{state.listIds.length ? ` (${state.listIds.length})` : ""}
        </button>
        {showLists && (
          <div className="mt-2 space-y-2 rounded-lg border border-border bg-surface p-3">
            {lists.length === 0 && <p className="text-sm text-muted">Aucune liste personnelle pour le moment.</p>}
            {lists.map((l) => {
              const inList = state.listIds.includes(l.id);
              return (
                <label key={l.id} className="flex min-h-11 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={inList}
                    disabled={busy}
                    onChange={() =>
                      call({ action: inList ? "list-remove" : "list-add", ref: bookRef, shelfId: l.id })
                    }
                  />
                  {l.name}
                </label>
              );
            })}
            <form
              className="flex gap-2 pt-1"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newName.trim()) return;
                await call({ action: "list-create", name: newName.trim(), ref: bookRef });
                setNewName("");
              }}
            >
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Nouvelle liste…"
                maxLength={60}
                className="min-h-11 min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-1 text-base"
              />
              <button disabled={busy} className="min-h-11 rounded-md bg-accent px-4 py-1 text-sm text-accent-foreground">
                Créer
              </button>
            </form>
          </div>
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
