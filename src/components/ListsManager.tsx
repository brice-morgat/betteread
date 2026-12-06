"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function CreateListForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const res = await fetch("/api/library", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "list-create", name: name.trim() }),
    });
    if (!res.ok) return setError((await res.json()).error ?? "Erreur");
    setName("");
    setError(null);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex max-w-md gap-2">
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Nouvelle liste (ex. Vacances, Prêtés…)"
        maxLength={60}
        aria-label="Nom de la nouvelle liste"
        className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 py-2 text-base outline-none focus:border-accent"
      />
      <button className="min-h-11 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-foreground">Créer</button>
      {error && <span role="alert" className="self-center text-sm text-danger">{error}</span>}
    </form>
  );
}

export function DeleteListButton({ shelfId, name }: { shelfId: string; name: string }) {
  const router = useRouter();
  return (
    <button
      onClick={async () => {
        if (!confirm(`Supprimer la liste « ${name} » ? Les livres restent dans votre bibliothèque.`)) return;
        await fetch("/api/library", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "list-delete", shelfId }),
        });
        router.refresh();
      }}
      className="inline-flex min-h-11 items-center px-2 text-xs text-muted hover:text-danger"
    >
      Supprimer
    </button>
  );
}
