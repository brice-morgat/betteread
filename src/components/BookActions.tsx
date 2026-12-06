"use client";

import { useState } from "react";
import type { LibraryState, Status } from "@/lib/library";
import { Sheet } from "./Sheet";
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
  readingDock,
  chapterTotal,
}: {
  bookRef: string;
  initial: LibraryState;
  initialLists: ListInfo[];
  readingDock?: boolean;
  chapterTotal?: number | null;
}) {
  const { state, lists, error, busy, call } = useLibrary(initial, initialLists);
  const [showLists, setShowLists] = useState(false);
  const [newName, setNewName] = useState("");

  const setStatus = (status: Status | null) => call({ action: "status", ref: bookRef, status });

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Statut de lecture" className="grid w-full grid-cols-3 gap-1 rounded-xl border border-border bg-background p-1">
        {OPTIONS.map((o) => {
          const active = state.status === o.value;
          return (
            <button
              key={o.value}
              disabled={busy}
              aria-pressed={active}
              onClick={() => setStatus(active ? null : o.value)}
              className={`min-h-11 rounded-lg px-1 py-2 text-sm font-medium ${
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
          bookRef={readingDock ? bookRef : undefined}
          chapterTotal={chapterTotal}
          onSave={(v) => call({ action: "progress", ref: bookRef, ...v })}
          onFinish={() => setStatus("read")}
        />
      )}

      <div>
        <button
          onClick={() => setShowLists(true)}
          aria-expanded={showLists}
          className="min-h-11 rounded-lg border border-border px-4 py-2 text-sm hover:border-accent"
        >
          + Ajouter à une liste{state.listIds.length ? ` (${state.listIds.length})` : ""}
        </button>
        <Sheet open={showLists} onClose={() => setShowLists(false)} title="Ajouter à une liste">
          <div className="space-y-2 py-2">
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
                const result = await call({ action: "list-create", name: newName.trim(), ref: bookRef });
                if (result) setNewName("");
              }}
            >
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                aria-label="Nom de la nouvelle liste"
                placeholder="Nouvelle liste…"
                maxLength={60}
                className="min-h-11 min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-1 text-base"
              />
              <button disabled={busy} className="min-h-11 rounded-md bg-accent px-4 py-1 text-sm text-accent-foreground">
                Créer
              </button>
            </form>
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          </div>
        </Sheet>
      </div>

      {error && !showLists && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
