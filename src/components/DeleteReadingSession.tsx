"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { USER_HEADER } from "@/lib/requestUser";

export function DeleteReadingSession({ id, userId, title }: { id: string; userId: string; title: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    if (!window.confirm(`Supprimer cette séance de lecture (« ${title} ») ?`)) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/sessions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json", [USER_HEADER]: userId },
        body: JSON.stringify({ id }),
      });
      if (response.ok || response.status === 404) {
        router.refresh();
        return;
      }
      const result = await response.json().catch(() => null);
      setError(result?.error ?? "Impossible de supprimer la séance.");
    } catch {
      setError("Impossible de supprimer la séance. Réessayez une fois en ligne.");
    }
    setBusy(false);
  }

  return (
    <div>
      <button
        type="button"
        disabled={busy}
        aria-label={`Supprimer la séance de lecture · ${title}`}
        onClick={remove}
        className="min-h-11 rounded-lg px-3 text-sm text-danger hover:bg-background disabled:opacity-60"
      >
        {busy ? "Suppression…" : "Supprimer"}
      </button>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}
