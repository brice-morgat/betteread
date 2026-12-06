"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LIST_TEMPLATES } from "@/data/listTemplates";
import { SORTS, SORT_LABEL, type ListSort } from "@/lib/listSort";
import { Sheet } from "./Sheet";

const OFFLINE = "Hors connexion: réessayez une fois en ligne.";

/** Écriture de liste: renvoie un message d'erreur, ou null en cas de succès. */
export async function postLibrary(body: Record<string, unknown>): Promise<string | null> {
  try {
    const res = await fetch("/api/library", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return null;
    return ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Erreur";
  } catch {
    return OFFLINE;
  }
}

const field =
  "w-full min-w-0 rounded-lg border border-border bg-surface px-3 py-2 text-base outline-none focus:border-accent";

export function CreateListButton({ existing }: { existing: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const taken = new Set(existing.map((n) => n.toLowerCase()));
  const templates = LIST_TEMPLATES.filter((t) => !taken.has(t.name.toLowerCase()));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!name.trim()) return setError("Saisissez un nom pour la liste.");
    setError(null);
    setBusy(true);
    const err = await postLibrary({ action: "list-create", name: name.trim(), description: description.trim() || undefined });
    setBusy(false);
    if (err) return setError(err);
    setName("");
    setDescription("");
    setOpen(false);
    setSaved(true);
    window.location.hash = "thematiques";
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          setError(null);
          setSaved(false);
          setOpen(true);
        }}
        className="min-h-11 rounded-lg bg-accent px-5 py-2 text-sm font-medium text-accent-foreground"
      >
        Nouvelle liste
      </button>
      <p role="status" className={saved ? "text-sm text-muted" : "sr-only"}>{saved && "Liste enregistrée."}</p>
      <Sheet open={open} onClose={() => { if (!busy) setOpen(false); }} title="Nouvelle liste">
        <form onSubmit={submit} className="max-w-xl space-y-3">
          {templates.length > 0 && (
            <div>
              <p className="mb-2 text-sm text-muted">Thèmes de départ</p>
              <ul className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
                {templates.map((t) => (
                  <li key={t.name} className="shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setName(t.name);
                        setDescription(t.description);
                      }}
                      className="min-h-11 whitespace-nowrap rounded-full border border-border bg-surface px-4 text-sm hover:border-accent"
                    >
                      {t.name}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nouvelle liste (ex. Médiéval, Vacances…)"
            maxLength={60}
            required
            aria-label="Nom de la nouvelle liste"
            className={field}
          />
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Description (facultative)"
            maxLength={500}
            rows={2}
            aria-label="Description de la nouvelle liste"
            className={field}
          />
          <div className="flex items-center gap-3">
            <button type="submit" disabled={busy} className="min-h-11 rounded-lg bg-accent px-5 py-2 text-sm font-medium text-accent-foreground disabled:opacity-60">
              {busy ? "Création…" : "Créer la liste"}
            </button>
            {error && <span role="alert" className="text-sm text-danger">{error}</span>}
          </div>
        </form>
      </Sheet>
    </>
  );
}

export function DeleteListButton({ shelfId, name, redirectTo }: { shelfId: string; name: string; redirectTo?: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        onClick={async () => {
          if (!confirm(`Supprimer la liste « ${name} » ? Les livres restent dans votre bibliothèque.`)) return;
          const err = await postLibrary({ action: "list-delete", shelfId });
          if (err) return setError(err);
          if (redirectTo) router.push(redirectTo);
          router.refresh();
        }}
        className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm text-muted hover:text-danger"
      >
        Supprimer la liste
      </button>
      {error && <span role="alert" className="text-sm text-danger">{error}</span>}
    </>
  );
}

/** Nom (sauf liste Goodreads) et description d'une liste. */
export function EditListForm({
  shelfId,
  name: initialName,
  description: initialDescription,
  fromGoodreads,
}: {
  shelfId: string;
  name: string;
  description: string | null;
  fromGoodreads: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const err = await postLibrary({
      action: "list-update",
      shelfId,
      ...(fromGoodreads ? {} : { name: name.trim() }),
      description: description.trim() || null,
    });
    setBusy(false);
    if (err) return setError(err);
    setError(null);
    setOpen(false);
    router.refresh();
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setName(initialName);
          setDescription(initialDescription ?? "");
          setOpen(true);
        }}
        className="inline-flex min-h-11 items-center rounded-lg border border-border bg-surface px-4 text-sm font-medium hover:border-accent"
      >
        Modifier
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="w-full max-w-xl space-y-3 rounded-xl border border-border bg-surface p-4">
      <div>
        <label htmlFor="list-name" className="mb-1 block text-sm font-medium">Nom</label>
        <input
          id="list-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          disabled={fromGoodreads}
          aria-describedby={fromGoodreads ? "list-name-hint" : undefined}
          className={`${field} disabled:opacity-60`}
        />
        {fromGoodreads && (
          <p id="list-name-hint" className="mt-1 text-sm text-muted">
            Cette liste vient de Goodreads: son nom ne peut pas changer (il sert à la synchronisation).
          </p>
        )}
      </div>
      <div>
        <label htmlFor="list-description" className="mb-1 block text-sm font-medium">Description</label>
        <textarea
          id="list-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={500}
          rows={3}
          className={field}
        />
        <p className="mt-1 text-xs text-muted">{description.length} / 500</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button disabled={busy} className="min-h-11 rounded-lg bg-accent px-5 text-sm font-medium text-accent-foreground disabled:opacity-60">
          Enregistrer
        </button>
        <button type="button" onClick={() => setOpen(false)} className="min-h-11 rounded-lg px-4 text-sm text-muted hover:text-foreground">
          Annuler
        </button>
        {error && <span role="alert" className="text-sm text-danger">{error}</span>}
      </div>
    </form>
  );
}

export function ListSortSelect({ shelfId, sort }: { shelfId: string; sort: ListSort }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-2">
      <label htmlFor="list-sort" className="text-sm text-muted">Trier par</label>
      <select
        id="list-sort"
        value={sort}
        onChange={async (e) => {
          const err = await postLibrary({ action: "list-update", shelfId, sort: e.target.value });
          setError(err);
          if (!err) router.refresh();
        }}
        className="min-h-11 rounded-lg border border-border bg-surface px-3 text-base outline-none focus:border-accent"
      >
        {SORTS.map((s) => (
          <option key={s} value={s}>{SORT_LABEL[s]}</option>
        ))}
      </select>
      {error && <span role="alert" className="text-sm text-danger">{error}</span>}
    </div>
  );
}
